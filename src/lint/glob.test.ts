import { describe, expect, it } from "vitest";
import { globToRegExp, matchesAny } from "./glob.js";

const matches = (pattern: string, path: string) => globToRegExp(pattern).test(path);

describe("globToRegExp", () => {
    it("matches a literal path exactly", () => {
        expect(matches("src/legacy/OldButton.tsx", "src/legacy/OldButton.tsx")).toBe(true);
        expect(matches("src/legacy/OldButton.tsx", "src/legacy/OldButton.tsx.bak")).toBe(false);
    });

    it("keeps a single star inside one segment", () => {
        expect(matches("src/*.tsx", "src/App.tsx")).toBe(true);
        expect(matches("src/*.tsx", "src/panels/App.tsx")).toBe(false);
    });

    it.each([
        ["src/demos/?.tsx", true],
        ["src/demos/??.tsx", false],
    ])("matches a supplementary Unicode character against %s: %s", (pattern, expected) => {
        expect(matches(pattern, "src/demos/𠮷.tsx")).toBe(expected);
    });

    it("lets a double star cross separators, including zero of them", () => {
        expect(matches("**/*.test.*", "src/lint/run.test.ts")).toBe(true);
        expect(matches("**/*.test.*", "run.test.ts")).toBe(true);
        expect(matches("**/__fixtures__/**", "src/lint/rules/__fixtures__/L1/fail.tsx")).toBe(true);
        expect(matches("**/__fixtures__/**", "src/lint/rules/fail.tsx")).toBe(false);
    });

    it.each([
        ["src/generated-**/Button.tsx", "src/generated-Button.tsx", false],
        ["src/generated-**/Button.tsx", "src/generated-a/Button.tsx", true],
        ["src/generated-**/Button.tsx", "src/generated-a/b/Button.tsx", true],
        ["**/Button.tsx", "Button.tsx", true],
        ["src/**/Button.tsx", "src/Button.tsx", true],
        ["src/generated-{**,legacy}/Button.tsx", "src/generated-Button.tsx", false],
        ["src/generated-{**,legacy}/Button.tsx", "src/generated-a/b/Button.tsx", true],
    ])("matches %s against %s: %s", (pattern, path, expected) => {
        expect(matches(pattern, path)).toBe(expected);
    });

    it("expands brace alternation", () => {
        expect(matches("src/**/*.{ts,tsx,css}", "src/react/Button.tsx")).toBe(true);
        expect(matches("src/**/*.{ts,tsx,css}", "src/styles/theme.css")).toBe(true);
        expect(matches("src/**/*.{ts,tsx,css}", "src/logo.svg")).toBe(false);
        expect(matches("src/{legacy,{new,shared}}/Button.tsx", "src/shared/Button.tsx")).toBe(true);
    });

    it.each([
        ["src/{**,legacy}/Button.tsx", "src/Button.tsx"],
        ["src/{**,legacy}/Button.tsx", "src/a/b/Button.tsx"],
        ["src/{**,legacy}/Button.tsx", "src/legacy/Button.tsx"],
        ["{**,a}/x", "x"],
        ["{a,**}/x", "x"],
        ["src/{legacy,{shared,**}}/Button.tsx", "src/Button.tsx"],
        ["src/{legacy,{**,shared}}/Button.tsx", "src/a/b/Button.tsx"],
        ["{a{b,c}/,d}/x", "ab//x"],
    ])("matches zero or more directories in %s against %s", (pattern, path) => {
        expect(matches(pattern, path)).toBe(true);
    });

    it.each([
        "src/{legacy}/Button.tsx",
        "src/{legacy/Button.tsx",
        "src/{legacy,shared/Button.tsx",
        "src/legacy}/Button.tsx",
        "src/{{legacy}}/Button.tsx",
    ])("matches literal braces in %s without throwing", (path) => {
        expect(matches(path, path)).toBe(true);
    });

    it("keeps separators in plain brace alternatives", () => {
        expect(matches("src/{**,legacy}/Button.tsx", "src/legacyButton.tsx")).toBe(false);
        expect(matches("{a,b}/x", "ax")).toBe(false);
        expect(matches("{a{b,c}/,d}/x", "ab/x")).toBe(false);
    });

    it("preserves literal braces around nested alternation", () => {
        expect(matches("src/{{legacy,shared}}/Button.tsx", "src/{legacy}/Button.tsx")).toBe(true);
        expect(matches("src/{{legacy,shared}}/Button.tsx", "src/legacy/Button.tsx")).toBe(false);
    });

    it("treats a comma outside braces as a literal", () => {
        expect(matches("src/a,b.css", "src/a,b.css")).toBe(true);
        expect(matches("src/a,b.css", "src/a.css")).toBe(false);
    });

    it("does not let a regex metacharacter in a path act as one", () => {
        expect(matches("src/a.css", "src/axcss")).toBe(false);
        expect(matches("src/(x).css", "src/(x).css")).toBe(true);
    });
});

describe("matchesAny", () => {
    it.each([
        "src/legacy/theme.css",
        "src/legacy/nested/theme.css",
        "src/modern/theme.css",
        "src/modern/nested/theme.css",
    ])("matches %s after slash-terminated alternatives", (path) => {
        expect(matchesAny(path, ["src/{legacy/,modern/}**/*.css"])).toBe(true);
    });

    it("requires every alternative, including nested ones, to end in a slash", () => {
        expect(
            matchesAny("src/shared/theme.css", ["src/{legacy/,{modern/,shared/}}**/*.css"]),
        ).toBe(true);
        expect(matchesAny("src/modern-theme.css", ["src/{legacy/,modern-}**/*.css"])).toBe(false);
    });

    it.each(["\n", "\r", "\u2028", "\u2029"])(
        "matches directory line terminator %j",
        (terminator) => {
            const path = `src/a${terminator}b/Button.tsx`;
            for (const pattern of [
                "src/*/Button.tsx",
                "src/**/Button.tsx",
                "src/**",
                "**/Button.tsx",
                "src/{**,legacy}/Button.tsx",
            ]) {
                expect(matchesAny(path, [pattern])).toBe(true);
            }
        },
    );

    it.each([
        ["src/legacy/Button.tsx", false],
        ["src/{legacy}/Button.tsx", true],
    ])("matches an exact brace path against %s: %s", (path, expected) => {
        expect(matchesAny(path, ["src/{legacy}/Button.tsx"])).toBe(expected);
    });

    it("is true when any pattern matches and false for an empty list", () => {
        expect(matchesAny("src/x.test.ts", ["**/__fixtures__/**", "**/*.test.*"])).toBe(true);
        expect(matchesAny("src/x.ts", ["**/*.test.*"])).toBe(false);
        expect(matchesAny("src/x.ts", [])).toBe(false);
    });
});
