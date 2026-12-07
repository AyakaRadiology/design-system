import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.js";

const VALID = {
    include: ["src/**/*.{ts,tsx,css}"],
    exclude: ["**/*.test.*"],
    themeFile: "src/styles/theme.css",
    rules: {
        L1: "error",
        L2: "error",
        L3: "error",
        L4: "error",
        L5: "error",
        L6: "error",
        L7: "error",
    },
    allow: [{ rule: "L5", path: "src/legacy/OldButton.tsx", reason: "replaced in #123" }],
};

function configFile(contents: unknown): string {
    const dir = mkdtempSync(join(tmpdir(), "design-lint-config-"));
    const path = join(dir, "design-lint.json");
    writeFileSync(path, typeof contents === "string" ? contents : JSON.stringify(contents));
    return path;
}

const load = (contents: unknown) => loadConfig(configFile(contents));

describe("loadConfig", () => {
    it("reads a complete config and anchors it to its own directory", () => {
        const path = configFile(VALID);
        const config = loadConfig(path);
        expect(config.themeFile).toBe("src/styles/theme.css");
        expect(config.rules.L1).toBe("error");
        expect(config.rules.L5).toBe("error");
        expect(config.allow).toEqual(VALID.allow);
        expect(path.startsWith(config.root)).toBe(true);
    });

    it("loads the same config with and without a UTF-8 BOM", () => {
        const json = JSON.stringify(VALID);
        const path = configFile(json);
        const config = loadConfig(path);

        writeFileSync(path, `\uFEFF${json}`, "utf8");
        expect(loadConfig(path)).toEqual(config);
    });

    it("treats a rule the config never names as off", () => {
        expect(load({ ...VALID, rules: { L1: "error" } }).rules).toEqual({
            L1: "error",
            L2: "off",
            L3: "off",
            L4: "off",
            L5: "off",
            L6: "off",
            L7: "off",
        });
    });

    it.each([{ rules: [] }, { rules: ["error"] }])(
        "refuses an array rule map (%j)",
        ({ rules }) => {
            const parse = () => load({ ...VALID, rules });
            expect(parse).toThrow(ConfigError);
            expect(parse).toThrow('"rules" must be an object');
        },
    );

    it("accepts an empty rule map with every rule off", () => {
        expect(load({ ...VALID, rules: {} }).rules).toEqual({
            L1: "off",
            L2: "off",
            L3: "off",
            L4: "off",
            L5: "off",
            L6: "off",
            L7: "off",
        });
    });

    it("defaults an absent allowlist to empty", () => {
        expect(load({ ...VALID, allow: undefined }).allow).toEqual([]);
    });

    it("rejects a misspelled top-level allow key", () => {
        const { allow, ...config } = VALID;
        const parse = () => load({ ...config, allowList: allow });
        expect(parse).toThrow(ConfigError);
        expect(parse).toThrow(
            'unknown key "allowList"; expected one of include, exclude, themeFile, rules, allow',
        );
    });

    it.each([
        ["rules", '"rules":{"L1":"error"},"rules":{"L2":"error"}'],
        ["L1", '"rules":{"L1":"error","L1":"off"}'],
        ["L1", String.raw`"rules":{"L1":"error","\u004c1":"off"}`],
        ["path", '"rules":{},"allow":[{"rule":"L1","path":"a","path":"b","reason":"why"}]'],
    ])("rejects duplicate JSON key %s in %s", (key, fields) => {
        const parse = () => load(`{"themeFile":"t.css","include":["src"],${fields}}`);
        expect(parse).toThrow(ConfigError);
        expect(parse).toThrow(`duplicate key "${key}"`);
    });

    it("accepts repeated keys in separate objects and key-like text in values", () => {
        const first = { rule: "L1", path: "src/one.css", reason: 'text { "rules": {} } \\' };
        const second = { rule: "L1", path: "src/two.css", reason: "why" };
        expect(load({ ...VALID, allow: [first, second] }).allow).toEqual([first, second]);
    });

    /* The rule this file exists for. An allowlist without reasons becomes a
     * list nobody can shorten, because nobody remembers which entries were
     * meant to be temporary. */
    it("refuses an allowlist entry with no reason", () => {
        expect(() => load({ ...VALID, allow: [{ rule: "L5", path: "src/x.tsx" }] })).toThrow(
            ConfigError,
        );
        expect(() =>
            load({ ...VALID, allow: [{ rule: "L5", path: "src/x.tsx", reason: "  " }] }),
        ).toThrow(/no reason/);
    });

    it("refuses an allowlist entry with no path", () => {
        expect(() => load({ ...VALID, allow: [{ rule: "L5", reason: "why" }] })).toThrow(/path/);
    });

    it("refuses an unknown rule id, wherever it appears", () => {
        expect(() => load({ ...VALID, rules: { L9: "error" } })).toThrow(/L9/);
        expect(() =>
            load({ ...VALID, allow: [{ rule: "L9", path: "src/x.tsx", reason: "why" }] }),
        ).toThrow(/L9/);
    });

    it("refuses a severity that is not error, warn or off", () => {
        expect(() => load({ ...VALID, rules: { ...VALID.rules, L1: "fatal" } })).toThrow(/fatal/);
    });

    it("refuses a config with no themeFile", () => {
        expect(() => load({ ...VALID, themeFile: undefined })).toThrow(/themeFile/);
    });

    it("refuses a config with no include list", () => {
        expect(() => load({ ...VALID, include: "src" })).toThrow(/include/);
    });

    it("says which file it could not read or parse", () => {
        expect(() => loadConfig("/nonexistent/design-lint.json")).toThrow(/cannot read/);
        expect(() => load("{ not json")).toThrow(/not valid JSON/);
    });
});
