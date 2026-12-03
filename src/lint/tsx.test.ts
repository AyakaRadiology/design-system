import ts from "typescript";
import { describe, expect, it } from "vitest";
import { L1 } from "./rules/L1-color-literal.js";
import { forEachStringLiteral, parseTsx } from "./tsx.js";
import type { RuleContext } from "./types.js";

const context: RuleContext = {
    themeFile: "theme.css",
    schemaTokens: new Set(),
    extensionPrefix: "x-",
};

describe("parseTsx", () => {
    it.each(["ts", "mts", "cts"])("finds colours after a generic arrow in .%s", (extension) => {
        const file = `a.${extension}`;
        const source = parseTsx(
            file,
            'const identity = <T>(value: T) => value; const color = "#ff0000";',
        );
        expect(L1.checkTsx?.(file, source, context)).toEqual([
            expect.objectContaining({
                rule: "L1",
                file,
                message: expect.stringContaining("#ff0000"),
            }),
        ]);
        expect(source.languageVariant).toBe(ts.LanguageVariant.Standard);
    });

    it.each(["tsx", "jsx"])("preserves JSX parsing for .%s", (extension) => {
        const file = `a.${extension}`;
        const source = parseTsx(file, 'const view = <div color="#ff0000" />;');
        expect(source.languageVariant).toBe(ts.LanguageVariant.JSX);
        expect(L1.checkTsx?.(file, source, context)).toHaveLength(1);
    });
});

describe("walk", () => {
    it("reports colours in source order after a deeply concatenated JSX attribute", () => {
        const file = "a.tsx";
        const chunks = Array<string>(5000).fill(JSON.stringify("A".repeat(76)));
        const source = parseTsx(
            file,
            [
                `const image = <img src={"data:image/png;base64," + ${chunks.join(" + ")}} />;`,
                'const style = { color: "#ff0000", backgroundColor: "#00ff00" };',
            ].join("\n"),
        );
        expect(L1.checkTsx?.(file, source, context)).toEqual([
            expect.objectContaining({
                rule: "L1",
                line: 2,
                message: expect.stringContaining("#ff0000"),
            }),
            expect.objectContaining({
                rule: "L1",
                line: 2,
                message: expect.stringContaining("#00ff00"),
            }),
        ]);
    });
});

describe("template literal locations", () => {
    it.each(["\n", "\r\n"])("reports source positions with line ending %j", (newline) => {
        const text = [
            "const plain = css`",
            ...Array<string>(9).fill(""),
            "  margin: 0;",
            "  color: #fff;",
            "`;",
            "const interpolated = css`",
            `  color: #abc; \${first}`,
            `  color: #def; \${second}`,
            "  /* \\u{1F600} */ color: \\x23123;",
            "`;",
        ].join(newline);
        const findings = L1.checkTsx?.("a.ts", parseTsx("a.ts", text), context);
        expect(findings?.map(({ line, col }) => [line, col])).toEqual([
            [12, 10],
            [15, 10],
            [16, 10],
            [17, 26],
        ]);
    });
});

describe("JSX attribute entities", () => {
    it.each(["&#1114112;", "&#x110000;", `&#${"9".repeat(400)};`, `&#x${"f".repeat(400)};`])(
        "preserves invalid numeric references and continues linting: %s",
        (entity) => {
            const text = `const view = <div title="${entity}" color="#ff0000" />;`;
            const source = parseTsx("a.tsx", text);
            const literals: string[] = [];
            expect(() =>
                forEachStringLiteral(source, (value) => literals.push(value)),
            ).not.toThrow();
            expect(literals).toEqual([entity, "#ff0000"]);
            expect(L1.checkTsx?.("a.tsx", source, context)).toContainEqual(
                expect.objectContaining({
                    rule: "L1",
                    line: 1,
                    col: text.indexOf("#ff0000") + 1,
                    message: expect.stringContaining("#ff0000"),
                }),
            );
        },
    );

    it.each(["&#35;", "&#x23;"])("finds a colour encoded with %s", (entity) => {
        const text = `const view = <svg fill="${entity}ff0000" />;`;
        expect(L1.checkTsx?.("a.tsx", parseTsx("a.tsx", text), context)).toEqual([
            expect.objectContaining({
                rule: "L1",
                line: 1,
                col: text.indexOf(entity) + 1,
                message: expect.stringContaining("#ff0000"),
            }),
        ]);
    });

    it.each([
        ["&#35;f&#102;0000", "#ff0000"],
        ["rgb&#40;255, 0, 0&#41;", "rgb("],
    ])("decodes entities within a colour: %s", (value, colour) => {
        const text = `const view = <svg fill="${value}" />;`;
        expect(L1.checkTsx?.("a.tsx", parseTsx("a.tsx", text), context)).toEqual([
            expect.objectContaining({ message: expect.stringContaining(colour) }),
        ]);
    });

    it("preserves positions after entities and across source lines", () => {
        const text = 'const view = <svg fill="&amp;&nbsp;&#x1F600; &#35;ff0000\n&#x23;00ff00" />;';
        expect(L1.checkTsx?.("a.tsx", parseTsx("a.tsx", text), context)).toEqual([
            expect.objectContaining({ line: 1, col: text.indexOf("&#35;") + 1 }),
            expect.objectContaining({ line: 2, col: 1 }),
        ]);
    });

    it.each([
        "&amp;&lt;&gt;&quot;&apos;&nbsp;&euro;&Alpha;&diams;",
        "&num;&lpar;&NotEqualTilde;",
        "&#0;&#128;&#x1F600;",
    ])("matches the compiler's entity decoding: %s", (value) => {
        const text = `const view = <svg fill="${value}" />;`;
        const emitted = ts.transpileModule(text, {
            compilerOptions: { jsx: ts.JsxEmit.React },
        }).outputText;
        const literals: string[] = [];
        forEachStringLiteral(parseTsx("a.tsx", text), (text) => literals.push(text));
        const emittedLiterals: string[] = [];
        forEachStringLiteral(parseTsx("a.ts", emitted), (text) => emittedLiterals.push(text));
        expect(emittedLiterals.at(-1)).toBe(literals[0]);
    });

    it.each([
        'const view = <svg fill="&num;ff0000" />;',
        'const view = <svg fill="rgb&lpar;255, 0, 0&rpar;" />;',
        'const view = <svg fill="&#X23;ff0000" />;',
        'const value = "&#35;ff0000";',
        'const view = <svg fill={"&#35;ff0000"} />;',
        'const view = <svg fill="&amp;#35;ff0000" />;',
        'const view = <svg fill="&unknown;ff0000" />;',
    ])("does not decode JavaScript strings, recursively, or unknown entities: %s", (text) => {
        expect(L1.checkTsx?.("a.tsx", parseTsx("a.tsx", text), context)).toEqual([]);
    });
});
