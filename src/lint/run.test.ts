import { spawnSync } from "node:child_process";
import {
    closeSync,
    existsSync,
    globSync,
    linkSync,
    mkdirSync,
    mkdtempSync,
    openSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { formatText, main, parseArgs } from "./cli.js";
import { ConfigError, loadConfig } from "./config.js";
import { run, selectFiles } from "./run.js";

vi.mock("node:fs", async (importOriginal) => {
    const fs = await importOriginal<typeof import("node:fs")>();
    return { ...fs, globSync: vi.fn(fs.globSync) };
});

/* A throwaway project on disk, because run() answers questions about file
 * selection and relative paths that a fake filesystem would answer for it. */
function project(files: Record<string, string>, config: object): string {
    const root = mkdtempSync(join(tmpdir(), "design-lint-run-"));
    for (const [path, contents] of Object.entries(files)) {
        const full = join(root, path);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, contents);
    }
    const configPath = join(root, "design-lint.json");
    writeFileSync(configPath, JSON.stringify(config));
    return configPath;
}

const ALL_ERROR = {
    L1: "error",
    L2: "error",
    L3: "error",
    L4: "error",
    L5: "error",
    L6: "error",
    L7: "error",
};
const BASE = {
    include: ["src/**/*.{ts,tsx,css}"],
    exclude: ["**/*.test.*"],
    themeFile: "src/styles/theme.css",
    rules: ALL_ERROR,
};

const OFFENDING =
    'export const Chip = () => <button className="p-5" style={{ color: "#fff" }} />;\n';
const CLEAN = 'export const Chip = () => <span className="p-4 bg-accent text-accent-fg" />;\n';
const THEME =
    ":root {\n  --accent: oklch(0.8 0.12 195);\n  --x-needle-tracker: var(--chart-1);\n}\n";

function runCli(configPath: string) {
    const bin = fileURLToPath(new URL("../../bin/design-lint.js", import.meta.url));
    const stdout = join(dirname(configPath), "stdout.txt");
    const stderr = join(dirname(configPath), "stderr.txt");
    const out = openSync(stdout, "w");
    const err = openSync(stderr, "w");
    try {
        const { error, status } = spawnSync(process.execPath, [bin, "--config", configPath], {
            stdio: ["ignore", out, err],
        });
        expect(error).toBeUndefined();
        return {
            status,
            stdout: readFileSync(stdout, "utf8"),
            stderr: readFileSync(stderr, "utf8"),
        };
    } finally {
        closeSync(out);
        closeSync(err);
    }
}

describe("selectFiles", () => {
    it("rejects a matching stylesheet symlink outside the project before reading it", () => {
        const configPath = project(
            { "src/theme.css": THEME },
            { ...BASE, include: ["src/**/*.css"] },
        );
        const root = dirname(configPath);
        const outside = `${root}.env`;
        // Built at runtime so no key-shaped literal is committed (gitleaks
        // generic-api-key flagged the plain string as a leaked key).
        const secret = ["API_KEY", "SECRET123"].join("=");
        try {
            writeFileSync(outside, secret);
            symlinkSync(outside, join(root, "src/linked.css"));

            const result = runCli(configPath);
            expect.soft(() => selectFiles(loadConfig(configPath))).toThrow(ConfigError);
            expect.soft(result.stdout).not.toContain(secret);
            expect.soft(result.stderr).not.toContain(secret);
            expect(result.status).toBe(2);
            expect(result.stderr).toContain("src/linked.css resolves outside the project root");
        } finally {
            rmSync(root, { recursive: true, force: true });
            rmSync(outside, { force: true });
        }
    });

    it("selects only regular files when src/** also matches directories", () => {
        const config = loadConfig(
            project({ "src/Button.tsx": CLEAN }, { ...BASE, include: ["src/**"] }),
        );
        expect(selectFiles(config)).toEqual(["src/Button.tsx"]);
    });

    it("returns the included files, relative to the config, in a stable order", () => {
        const config = loadConfig(
            project(
                { "src/b.tsx": CLEAN, "src/a.tsx": CLEAN, "src/styles/theme.css": THEME },
                BASE,
            ),
        );
        expect(selectFiles(config)).toEqual(["src/a.tsx", "src/b.tsx", "src/styles/theme.css"]);
    });

    it.each(["**/*.test.*", "./src/../**/*.test.*"])("drops files excluded by %s", (pattern) => {
        const config = loadConfig(
            project(
                { "src/a.tsx": CLEAN, "src/a.test.tsx": OFFENDING, "src/styles/theme.css": THEME },
                { ...BASE, exclude: [pattern] },
            ),
        );
        expect(selectFiles(config)).toEqual(["src/a.tsx", "src/styles/theme.css"]);
    });

    it("ignores a file the include patterns do not name", () => {
        const config = loadConfig(
            project(
                {
                    "src/a.tsx": CLEAN,
                    "src/notes.md": "# not linted",
                    "src/styles/theme.css": THEME,
                },
                BASE,
            ),
        );
        expect(selectFiles(config)).toEqual(["src/a.tsx", "src/styles/theme.css"]);
    });
});

describe("run", () => {
    it.each([
        ["dark:border-2 dark:bg-cover dark:text-lg dark:shadow-md dark:ring-2", 0],
        ["dark:bg-white dark:border-gray-700 dark:text-slate-200 dark:hover:bg-red-500", 1],
    ])("uses only colour twins to fail an L4 error gate (%s)", (classes, exitCode) => {
        const source = `<div className="${classes}" />`;
        const config = loadConfig(
            project(
                { "src/a.tsx": source },
                {
                    ...BASE,
                    rules: { L4: "error" },
                },
            ),
        );
        const result = run(config);
        expect(result.exitCode).toBe(exitCode);
        expect(result.findings).toHaveLength(exitCode === 0 ? 0 : 4);
    });

    it.each([
        [CLEAN, 0],
        [OFFENDING, 1],
    ] as const)("lints src/** without reading directories (%s)", (source, exitCode) => {
        const config = loadConfig(
            project({ "src/Button.tsx": source }, { ...BASE, include: ["src/**"] }),
        );
        const result = run(config);
        expect(result.filesChecked).toBe(1);
        expect(result.exitCode).toBe(exitCode);
        expect(result.findings.every((finding) => finding.file === "src/Button.tsx")).toBe(true);
    });

    it("passes a clean project", () => {
        const result = run(
            loadConfig(project({ "src/a.tsx": CLEAN, "src/styles/theme.css": THEME }, BASE)),
        );
        expect(result.findings).toEqual([]);
        expect(result.exitCode).toBe(0);
        expect(result.filesChecked).toBe(2);
    });

    it("reports every rule a file breaks, and exits 1", () => {
        const result = run(
            loadConfig(project({ "src/a.tsx": OFFENDING, "src/styles/theme.css": THEME }, BASE)),
        );
        expect(new Set(result.findings.map((finding) => finding.rule))).toEqual(
            new Set(["L1", "L2", "L3", "L5"]),
        );
        expect(result.exitCode).toBe(1);
    });

    it("orders findings by file, then line, then column", () => {
        const result = run(
            loadConfig(
                project(
                    {
                        "src/b.tsx": OFFENDING,
                        "src/a.tsx": OFFENDING,
                        "src/styles/theme.css": THEME,
                    },
                    BASE,
                ),
            ),
        );
        const files = result.findings.map((finding) => finding.file);
        expect(files).toEqual([...files].sort());
    });

    it("drops a finding an allowlist entry covers, and nothing else", () => {
        const configPath = project(
            { "src/a.tsx": OFFENDING, "src/styles/theme.css": THEME },
            {
                ...BASE,
                allow: [{ rule: "L5", path: "src/a.tsx", reason: "replaced in #123" }],
            },
        );
        const rules = new Set(run(loadConfig(configPath)).findings.map((finding) => finding.rule));
        expect(rules.has("L5")).toBe(false);
        expect(rules.has("L1")).toBe(true);
    });

    it.each(["src/react/Button.tsx", "./src/react/Button.tsx", "src/./react/../react/Button.tsx"])(
        "suppresses the L5 finding with allow path %s",
        (path) => {
            const file = "src/react/Button.tsx";
            const configPath = project(
                { [file]: "export const Button = () => <button />;\n" },
                {
                    ...BASE,
                    include: [file],
                    allow: [{ rule: "L5", path, reason: "shared Button primitive" }],
                },
            );
            try {
                expect(run(loadConfig(configPath))).toEqual({
                    findings: [],
                    exitCode: 0,
                    filesChecked: 1,
                });
            } finally {
                rmSync(dirname(configPath), { recursive: true, force: true });
            }
        },
    );

    it.each(["src/legacy/**", "./src/{unused/../archive,legacy}/**"])(
        "accepts the allowlist glob %s",
        (path) => {
            const configPath = project(
                { "src/legacy/a.tsx": OFFENDING, "src/styles/theme.css": THEME },
                {
                    ...BASE,
                    allow: [{ rule: "L5", path, reason: "migrated in S4" }],
                },
            );
            expect(
                run(loadConfig(configPath)).findings.some((finding) => finding.rule === "L5"),
            ).toBe(false);
        },
    );

    it.each([
        ["NFC", "NFD"],
        ["NFD", "NFC"],
    ] as const)(
        "matches %s allow and exclude patterns against a %s path",
        (patternForm, fileForm) => {
            const directory = "src/Café";
            const file = `${directory}/OldButton.tsx`.normalize(fileForm);
            const path = `${directory}/OldButton.tsx`.normalize(patternForm);
            const config = loadConfig(
                project(
                    { [file]: "export const OldButton = () => <button />;\n" },
                    { ...BASE, allow: [{ rule: "L5", path, reason: "legacy button" }] },
                ),
            );
            try {
                vi.mocked(globSync).mockReturnValueOnce([file]);
                expect.soft(run(config)).toEqual({ findings: [], exitCode: 0, filesChecked: 1 });

                vi.mocked(globSync).mockReturnValueOnce([file]);
                const exclude = [`${directory}/*.tsx`.normalize(patternForm)];
                expect(run({ ...config, allow: [], exclude })).toEqual({
                    findings: [],
                    exitCode: 0,
                    filesChecked: 0,
                });
            } finally {
                rmSync(config.root, { recursive: true, force: true });
            }
        },
    );

    it("reports a warn rule without failing the run", () => {
        const configPath = project(
            { "src/a.tsx": OFFENDING, "src/styles/theme.css": THEME },
            {
                ...BASE,
                rules: { L3: "warn" },
            },
        );
        const result = run(loadConfig(configPath));
        expect(result.findings.map((finding) => finding.severity)).toEqual(["warn"]);
        expect(result.exitCode).toBe(0);
    });

    it("does not run a rule that is off", () => {
        const configPath = project(
            { "src/a.tsx": OFFENDING, "src/styles/theme.css": THEME },
            {
                ...BASE,
                rules: { ...ALL_ERROR, L1: "off", L2: "off", L3: "off", L5: "off" },
            },
        );
        expect(run(loadConfig(configPath)).findings).toEqual([]);
    });

    it("lets the theme file hold the values, and no other file", () => {
        const configPath = project(
            {
                "src/styles/theme.css": THEME,
                "src/other.css": ".x { --accent: oklch(0.5 0.1 200); }\n",
            },
            BASE,
        );
        const findings = run(loadConfig(configPath)).findings;
        expect(findings.every((finding) => finding.file === "src/other.css")).toBe(true);
        expect(findings.map((finding) => finding.rule).sort()).toEqual(["L1", "L6"]);
    });

    it("recognises the theme file with a leading ./", () => {
        const result = run(
            loadConfig(
                project(
                    { "src/styles/theme.css": THEME },
                    {
                        ...BASE,
                        include: ["src/styles/theme.css"],
                        themeFile: "./src/styles/theme.css",
                    },
                ),
            ),
        );
        expect(result.findings).toEqual([]);
        expect(result.exitCode).toBe(0);
        expect(result.filesChecked).toBe(1);
    });

    it.each([
        ["NFC", "NFD"],
        ["NFD", "NFC"],
    ] as const)("recognises a %s theme path listed in %s", (configuredForm, listedForm) => {
        const themeFile = "src/Café/theme.css".normalize(configuredForm);
        const listedPath = "src/Café/theme.css".normalize(listedForm);
        const config = loadConfig(
            project({ [listedPath]: ":root { --bg: #121212; }" }, { ...BASE, themeFile }),
        );
        try {
            const configuredPath = join(config.root, themeFile);
            // On volumes that distinguish the spellings, make both names refer to the same file.
            if (!existsSync(configuredPath)) {
                mkdirSync(dirname(configuredPath), { recursive: true });
                linkSync(join(config.root, listedPath), configuredPath);
            }
            vi.mocked(globSync).mockReturnValueOnce([listedPath]);

            expect(run(config)).toEqual({ findings: [], exitCode: 0, filesChecked: 1 });
        } finally {
            rmSync(config.root, { recursive: true, force: true });
        }
    });

    it("reports how many files it read", () => {
        const configPath = project(
            { "src/styles/theme.css": THEME },
            { ...BASE, include: ["app/**/*.tsx"] },
        );
        expect(run(loadConfig(configPath)).filesChecked).toBe(0);
    });
});

describe("the command line", () => {
    it.each([
        ['"p-4"', 0, []],
        ["p-5", 2, ["design-lint: src/Control.tsx:1:45 invalid TSX syntax"]],
    ] as const)("checks TSX with className=%s", (classValue, exitCode, errors) => {
        const source = `export const Control = () => <div className=${classValue} />;`;
        const configPath = project(
            { "src/Control.tsx": source },
            { ...BASE, rules: { L3: "error" } },
        );
        try {
            const stdout: string[] = [];
            const stderr: string[] = [];
            const status = main(
                ["--config", configPath],
                (line) => stdout.push(line),
                (line) => stderr.push(line),
            );
            expect(status).toBe(exitCode);
            expect(stderr).toEqual(errors);
            expect(stdout).toEqual(
                exitCode === 0 ? ["design-lint: 1 file(s), 0 error(s), 0 warning(s)"] : [],
            );
        } finally {
            rmSync(dirname(configPath), { recursive: true, force: true });
        }
    });

    it("escapes the filename and omits source text from a CSS syntax error", () => {
        const source = "INVALID_CSS=PRIVATE_TEXT";
        const configPath = project({ "src/bad\u0085file.css": source }, BASE);
        try {
            const result = runCli(configPath);
            expect.soft(result.stdout).not.toContain(source);
            expect.soft(result.stderr).not.toContain(source);
            expect(result.status).toBe(2);
            expect(result.stderr).toBe(
                "design-lint: src/bad\\u0085file.css:1:1 invalid CSS syntax\n",
            );
        } finally {
            rmSync(dirname(configPath), { recursive: true, force: true });
        }
    });

    it("defaults the config path and the format", () => {
        expect(parseArgs([])).toEqual({ config: "design-lint.json", format: "text" });
    });

    it("reads --config and --format", () => {
        expect(parseArgs(["--config", "a.json", "--format", "json"])).toEqual({
            config: "a.json",
            format: "json",
        });
    });

    it("refuses an unknown argument, a missing path and a bad format", () => {
        expect(() => parseArgs(["--wat"])).toThrow(ConfigError);
        expect(() => parseArgs(["--config"])).toThrow(/needs a path/);
        expect(() => parseArgs(["--format", "yaml"])).toThrow(/text/);
    });

    it("prints one line per finding", () => {
        const findings = run(
            loadConfig(project({ "src/a.tsx": OFFENDING, "src/styles/theme.css": THEME }, BASE)),
        ).findings;
        const text = formatText(findings);
        expect(text.split("\n")).toHaveLength(findings.length);
        expect(text).toMatch(/^src\/a\.tsx:1:\d+ L\d error /m);
    });

    it("exits 2 on an unusable config, saying which one", () => {
        const said: string[] = [];
        expect(
            main(
                ["--config", "/nonexistent/design-lint.json"],
                () => {},
                (line) => said.push(line),
            ),
        ).toBe(2);
        expect(said.join("\n")).toMatch(/cannot read/);
    });

    it("exits 2 on a bad argument", () => {
        expect(
            main(
                ["--format", "yaml"],
                () => {},
                () => {},
            ),
        ).toBe(2);
    });

    it("exits 1 and prints the findings, or 0 and prints the count", () => {
        const dirty = project({ "src/a.tsx": OFFENDING, "src/styles/theme.css": THEME }, BASE);
        const clean = project({ "src/a.tsx": CLEAN, "src/styles/theme.css": THEME }, BASE);
        const said: string[] = [];
        expect(
            main(
                ["--config", dirty],
                (line) => said.push(String(line)),
                () => {},
            ),
        ).toBe(1);
        expect(said.join("\n")).toMatch(/L1 error/);
        said.length = 0;
        expect(
            main(
                ["--config", clean],
                (line) => said.push(String(line)),
                () => {},
            ),
        ).toBe(0);
        expect(said.join("\n")).toMatch(/2 file\(s\), 0 error\(s\)/);
    });

    /* A renamed directory or a typo in a glob leaves CI green while the gate
     * checks nothing — the one failure mode that looks exactly like success. */
    it("exits 2 when the include patterns match no files, in either format", () => {
        const configPath = project({ "src/a.tsx": CLEAN }, { ...BASE, include: ["app/**/*.tsx"] });
        try {
            const runInFormat = (format: "text" | "json") => {
                const stdout: string[] = [];
                const stderr: string[] = [];
                const status = main(
                    ["--config", configPath, "--format", format],
                    (line) => stdout.push(line),
                    (line) => stderr.push(line),
                );
                return { status, stdout, stderr };
            };

            const text = runInFormat("text");
            expect(text.status).toBe(2);
            expect(text.stdout).toEqual([]);
            expect(text.stderr).toEqual([
                `design-lint: the "include" patterns matched no files under ${dirname(configPath)} — the gate would have checked nothing`,
            ]);

            const json = runInFormat("json");
            expect(json.status).toBe(2);
            expect(json.stdout).toEqual([
                JSON.stringify({ findings: [], filesChecked: 0 }, null, 2),
            ]);
            expect(json.stderr).toEqual(text.stderr);
        } finally {
            rmSync(dirname(configPath), { recursive: true, force: true });
        }
    });

    it("reports the package directory when a nested config matches no files", () => {
        const root = mkdtempSync(join(tmpdir(), "design-lint-monorepo-"));
        const packageRoot = join(root, "packages", "ui");
        const configPath = join(packageRoot, "design-lint.json");
        const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
        try {
            mkdirSync(packageRoot, { recursive: true });
            writeFileSync(configPath, JSON.stringify({ ...BASE, include: ["old-src/**/*.tsx"] }));
            const errors: string[] = [];
            expect(
                main(
                    ["--config", configPath],
                    () => {},
                    (line) => errors.push(line),
                ),
            ).toBe(2);
            expect(errors.join("\n")).toContain(`matched no files under ${packageRoot} —`);
        } finally {
            cwd.mockRestore();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("emits machine-readable findings with --format json", () => {
        const configPath = project({ "src/a.tsx": OFFENDING, "src/styles/theme.css": THEME }, BASE);
        const said: string[] = [];
        expect(
            main(
                ["--config", configPath, "--format", "json"],
                (line) => said.push(String(line)),
                () => {},
            ),
        ).toBe(1);
        const parsed = JSON.parse(said.join("\n"));
        expect(parsed.filesChecked).toBe(2);
        expect(parsed.findings[0]).toMatchObject({ file: "src/a.tsx", severity: "error" });
    });
});
