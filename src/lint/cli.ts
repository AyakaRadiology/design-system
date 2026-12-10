import { type Config, ConfigError, loadConfig } from "./config.js";
import { run } from "./run.js";
import type { Finding } from "./types.js";

const DEFAULT_CONFIG = "design-lint.json";
const USAGE = `design-lint [--config ${DEFAULT_CONFIG}] [--format text|json]

Checks a consumer's components and CSS against the design system's rules
L1–L7. See https://github.com/AyakaRadiology/design-system#the-gate.`;

interface Options {
    config: string;
    format: "text" | "json";
}

export function parseArgs(argv: readonly string[]): Options | "help" {
    const options: Options = { config: DEFAULT_CONFIG, format: "text" };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--help" || arg === "-h") return "help";
        if (arg === "--config") {
            const value = argv[++i];
            if (value === undefined) throw new ConfigError("--config needs a path");
            options.config = value;
        } else if (arg === "--format") {
            const value = argv[++i];
            if (value !== "text" && value !== "json")
                throw new ConfigError(`--format must be "text" or "json", not ${String(value)}`);
            options.format = value;
        } else {
            throw new ConfigError(`unknown argument ${String(arg)}`);
        }
    }
    return options;
}

function escapeControls(text: string): string {
    return text.replace(
        /\p{Cc}/gu,
        (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
}

export function formatText(findings: readonly Finding[]): string {
    // Escape the whole line, including untrusted file names. Only
    // the formatter's own separators may introduce newlines.
    return findings
        .map((finding) =>
            escapeControls(
                `${finding.file}:${finding.line}:${finding.col} ${finding.rule} ${finding.severity} ${finding.message}`,
            )
                // Actions trims leading whitespace for :: commands and scans the whole line for ##[.
                .replace(/^\s*::/u, "./$&")
                .replaceAll("##[", "##\\u005b"),
        )
        .join("\n");
}

/** The CLI body, exported so it can be tested without spawning a process. */
export function main(
    argv: readonly string[],
    write = console.log,
    writeError = console.error,
): 0 | 1 | 2 {
    let options: Options | "help";
    try {
        options = parseArgs(argv);
    } catch (error) {
        writeError(escapeControls(`design-lint: ${(error as Error).message}`));
        writeError(USAGE);
        return 2;
    }
    if (options === "help") {
        write(USAGE);
        return 0;
    }

    let config: Config;
    let result: ReturnType<typeof run>;
    try {
        config = loadConfig(options.config);
        result = run(config);
    } catch (error) {
        if (error instanceof ConfigError) {
            writeError(escapeControls(`design-lint: ${error.message}`));
            return 2;
        }
        throw error;
    }

    if (options.format === "json") {
        write(
            JSON.stringify(
                { findings: result.findings, filesChecked: result.filesChecked },
                null,
                2,
            ),
        );
    }

    // A renamed directory or a typo in a glob must fail CI when nothing is checked.
    if (result.filesChecked === 0) {
        writeError(
            escapeControls(
                `design-lint: the "include" patterns matched no files under ${config.root} — the gate would have checked nothing`,
            ),
        );
        return 2;
    }

    if (options.format === "json") return result.exitCode;
    if (result.findings.length > 0) write(formatText(result.findings));

    const errors = result.findings.filter((finding) => finding.severity === "error").length;
    const warnings = result.findings.length - errors;
    write(
        `design-lint: ${result.filesChecked} file(s), ${errors} error(s), ${warnings} warning(s)`,
    );
    return result.exitCode;
}

/* No auto-run on import. `bin/design-lint.js` is the only entry point, and a
 * module that exited the process on import would take the test runner with it
 * — and would run main twice, since the bin's own path contains this module's
 * name. */
