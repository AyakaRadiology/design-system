import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { loadPackageSchema } from "../schema.js";
import { parseTsx } from "../tsx.js";
import type { RuleContext, RuleFinding, RuleId } from "../types.js";
import { RULES } from "./index.js";

/* Every rule is exercised the way a consumer meets it: a file that should fail
 * and a file that should pass, both real source on disk rather than a string in
 * a test. The fail cases assert the exact LINES, because a rule that fires on
 * the right file for the wrong reason is a rule that will fire on the wrong
 * file tomorrow. */

const fixtures = fileURLToPath(new URL("./__fixtures__/", import.meta.url).href);
const schema = loadPackageSchema();

const context = (themeFile = "src/styles/theme.css"): RuleContext => ({
    themeFile,
    schemaTokens: new Set(Object.keys(schema.tokens)),
    extensionPrefix: schema.extensionPrefix,
});

function check(rule: RuleId, fixture: string, as = fixture, themeFile?: string): RuleFinding[] {
    const text = readFileSync(`${fixtures}${fixture}`, "utf8");
    const definition = RULES[rule];
    const ctx = context(themeFile);
    if (fixture.endsWith(".css"))
        return definition.checkCss?.(as, postcss.parse(text, { from: as }), ctx) ?? [];
    return definition.checkTsx?.(as, parseTsx(as, text), ctx) ?? [];
}

const lines = (findings: RuleFinding[]) => findings.map((finding) => finding.line);

describe("L1 — colour literal", () => {
    it.each(["url(", 'url("', "url('", "url( "])(
        "bounds scanning time for unterminated %s prefixes",
        (prefix) => {
            // A subprocess deadline also interrupts a synchronous regex stall.
            const result = execFileSync(
                "bun",
                [
                    "-e",
                    `import postcss from "postcss";
                    import { L1 } from ${JSON.stringify(fileURLToPath(new URL("./L1-color-literal.ts", import.meta.url)))};
                    const root = postcss.root().append(postcss.decl({
                        prop: "background", value: ${JSON.stringify(prefix)} + "url(".repeat(200000) + " #fff"
                    }));
                    const start = performance.now();
                    const findings = L1.checkCss("consumer.css", root, {
                        themeFile: "theme.css", schemaTokens: new Set(), extensionPrefix: "x-"
                    });
                    console.log(JSON.stringify({ elapsed: performance.now() - start, findings }));`,
                ],
                { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "pipe"] },
            );
            const { elapsed, findings } = JSON.parse(result);
            expect(elapsed).toBeLessThan(1000);
            expect(findings).toEqual([
                expect.objectContaining({
                    message: expect.stringContaining("colour literal #fff"),
                }),
            ]);
        },
    );

    it.each([
        ["filter", "url(#fade)"],
        ["background", 'url("/icons.svg#add")'],
        ["mask", "url(#m1a)"],
        ["mask", "URL( '#fade' ) url(#add)"],
        ["background", 'url("/icons(1).svg#add")'],
        ["background", String.raw`url(/icons\).svg#add)`],
    ])("ignores resource URLs in %s: %s", (property, value) => {
        const css = postcss.parse(`a { ${property}: ${value}; }`);
        expect(RULES.L1.checkCss?.("consumer.css", css, context())).toEqual([]);
        const source = parseTsx(
            "consumer.tsx",
            `<div style={{${property}: ${JSON.stringify(value)}}} />`,
        );
        expect(RULES.L1.checkTsx?.("consumer.tsx", source, context())).toEqual([]);
    });

    it.each([`url("\${spriteUrl}#fade")`, `url('\${x}#fade')`, `url(\${x}#fade)`])(
        "ignores interpolated SVG filter references: %s",
        (value) => {
            const text = `<feGaussianBlur filter={\`${value}\`} />`;
            const source = parseTsx("consumer.tsx", text);
            expect(RULES.L1.checkTsx?.("consumer.tsx", source, context())).toEqual([]);
        },
    );

    it.each([`\${x} #fff`, `url("\${x}#fade") #fff`])(
        "reports colours outside interpolated resource URLs: %s",
        (value) => {
            const text = `<div style={{background: \`${value}\`}} />`;
            const source = parseTsx("consumer.tsx", text);
            expect(RULES.L1.checkTsx?.("consumer.tsx", source, context())).toEqual([
                expect.objectContaining({
                    col: text.indexOf("#fff") + 1,
                    message: expect.stringContaining("colour literal #fff"),
                }),
            ]);
        },
    );

    it.each(["url(#fade) #fff", '#fff url("/icons.svg#add")', "url(#fade) rgb(0 0 0)"])(
        "still reports real colours alongside URLs: %s",
        (value) => {
            const literal = value.includes("#fff") ? "#fff" : "rgb(";
            const css = postcss.parse(`a { background: ${value}; }`);
            expect(RULES.L1.checkCss?.("consumer.css", css, context())).toEqual([
                expect.objectContaining({
                    message: expect.stringContaining(`colour literal ${literal}`),
                }),
            ]);
            const text = `<div style={{background: ${JSON.stringify(value)}}} />`;
            const source = parseTsx("consumer.tsx", text);
            expect(RULES.L1.checkTsx?.("consumer.tsx", source, context())).toEqual([
                expect.objectContaining({
                    col: text.indexOf(literal) + 1,
                    message: expect.stringContaining(`colour literal ${literal}`),
                }),
            ]);
        },
    );

    it.each([
        ["mask: url(#fade)", null],
        ['background: url("icons.svg#face")', null],
        ["filter: URL( '#fade' )", null],
        ['mask: url("icons).svg#face")', null],
        [String.raw`mask: url(icons\).svg#face)`, null],
        ["mask: url(#fade), url(#face)", null],
        ["color: #fade", "#fade"],
        ["background: url(a.png) #fff", "#fff"],
        ['background: url("icons.svg#face") #fff', "#fff"],
        ["background: #fade url(#face)", "#fade"],
        ["background: url(#fade) rgb(0 0 0)", "rgb("],
    ])("ignores URL references but checks colours in %s", (declaration, literal) => {
        const css = postcss.parse(`.panel { ${declaration}; }`);
        const findings = RULES.L1.checkCss?.("consumer.css", css, context());
        expect(findings).toHaveLength(literal === null ? 0 : 1);
        if (literal !== null) expect(findings?.[0]?.message).toContain(`colour literal ${literal}`);
    });

    it.each([
        ["#fff-icon", 0],
        ["#abc-def", 0],
        ["#fff_x", 0],
        ["#Cafeメニュー", 0],
        ["#abc𝟙", 0],
        ["#abc\u0301", 0],
        ["#1 in the queue", 0],
        ["#fff", 1],
        ["#Cafe", 1],
        ["#1e293b", 1],
        ["dark:bg-[#fff]", 1],
    ])("distinguishes colours from identifiers in %s", (value, count) => {
        const css = postcss.parse(`a { content: "${value}"; }`);
        expect(RULES.L1.checkCss?.("consumer.css", css, context())).toHaveLength(count);
        const source = parseTsx("consumer.tsx", `const label = "${value}";`);
        expect(RULES.L1.checkTsx?.("consumer.tsx", source, context())).toHaveLength(count);
    });

    it.each([
        ["#abcde", 0],
        ["#abcdef0", 0],
        ["#12345", 0],
        ["#1234567", 0],
        ["#abc", 1],
        ["#abcd", 1],
        ["#aabbcc", 1],
        ["#aabbccdd", 1],
    ])("checks CSS hex colour lengths in %s", (value, count) => {
        const source = parseTsx("consumer.tsx", `document.querySelector("${value}")`);
        expect(RULES.L1.checkTsx?.("consumer.tsx", source, context())).toHaveLength(count);
        const css = postcss.parse(`.probe { color: ${value}; }`);
        expect(RULES.L1.checkCss?.("consumer.css", css, context())).toHaveLength(count);
    });

    it("catches a hex, a function form and one inside a template", () => {
        expect(lines(check("L1", "L1-color-literal/fail.tsx"))).toEqual([2, 3, 4]);
    });

    it("catches a colour in a CSS declaration value", () => {
        expect(lines(check("L1", "L1-color-literal/fail.css"))).toEqual([2, 3]);
    });

    it("reports a colour literal at the location of its @apply rule", () => {
        const ctx = context();
        const css = postcss.parse(".card { @apply bg-[#fff]; }");
        expect(RULES.L1.checkCss?.("consumer.css", css, ctx)).toEqual([
            {
                rule: "L1",
                file: "consumer.css",
                line: 1,
                col: 9,
                message: expect.stringContaining("colour literal #fff"),
            },
        ]);
        expect(RULES.L1.checkCss?.(ctx.themeFile, css, ctx)).toEqual([]);
    });

    it("allows semantic tokens and resource URLs in @apply", () => {
        const css = postcss.parse(".card { @apply bg-accent bg-[url(#fade)]; }");
        expect(RULES.L1.checkCss?.("consumer.css", css, context())).toEqual([]);
    });

    it("passes tokens, and does not read a numbered string as a hex", () => {
        expect(check("L1", "L1-color-literal/pass.tsx")).toEqual([]);
        expect(check("L1", "L1-color-literal/pass.css")).toEqual([]);
    });

    /* The theme file is where the values legitimately live. */
    it("exempts the theme file", () => {
        expect(
            check(
                "L1",
                "L1-color-literal/fail.css",
                "src/styles/theme.css",
                "src/styles/theme.css",
            ),
        ).toEqual([]);
    });
});

describe("L2 — inline style", () => {
    it("catches a non-geometry key, a variable style and a spread", () => {
        expect(lines(check("L2", "L2-inline-style/fail.tsx"))).toEqual([4, 5, 6, 7, 8, 9]);
    });

    it("passes custom properties and geometry", () => {
        expect(check("L2", "L2-inline-style/pass.tsx")).toEqual([]);
    });

    /* A custom property cannot be spelled without a type assertion, so the
     * rule reads through one. It reads through it in both directions: the
     * keys inside an assertion are still checked, and an assertion over a
     * variable is still a value whose keys nobody can see. */
    it("reads through a type assertion without losing the keys behind it", () => {
        const findings = check("L2", "L2-inline-style/fail.tsx");
        expect(findings[4]?.message).toContain("not an object literal");
        expect(findings[5]?.message).toContain("color");
    });

    it("names the offending key", () => {
        const findings = check("L2", "L2-inline-style/fail.tsx");
        expect(findings[0]?.message).toContain("background");
        expect(findings[1]?.message).toContain("padding");
    });
});

describe("L3 — off-scale value", () => {
    it.each(["scroll-mt-5", "md:scroll-px-7"])("allows scroll spacing in %s", (classes) => {
        const file = "consumer.tsx";
        const source = parseTsx(file, `<div className="${classes}" />`);
        expect(RULES.L3.checkTsx?.(file, source, context())).toEqual([]);
    });

    it.each(["mt-5", "foo mt-5", "md:mt-5", "md:-mt-5"])(
        "flags off-scale layout spacing in %s",
        (classes) => {
            const file = "consumer.tsx";
            const source = parseTsx(file, `<div className="${classes}" />`);
            const findings = RULES.L3.checkTsx?.(file, source, context());
            expect(findings?.map((finding) => finding.rule)).toEqual(["L3"]);
        },
    );

    it.each(["mt-[-13px]", "-mt-[13px]", "text-[13px]", "text-[length:13px]"])(
        "catches an arbitrary length in %s",
        (classes) => {
            const file = "consumer.tsx";
            const source = parseTsx(file, `<div className="${classes}" />`);
            const findings = RULES.L3.checkTsx?.(file, source, context());
            expect(findings?.map((finding) => finding.rule)).toEqual(["L3"]);
        },
    );

    it("catches an arbitrary length and the 5/7/9 spacing steps", () => {
        expect(lines(check("L3", "L3-off-scale/fail.tsx"))).toEqual([4, 5, 5, 6]);
    });

    /* Width and max-width utilities are exempt by construction — they are not
     * in the prefix list, because w-96 and max-w-3xl are the sanctioned way to
     * size a container. */
    it("passes scale steps and container widths", () => {
        expect(check("L3", "L3-off-scale/pass.tsx")).toEqual([]);
    });
});

describe("L4 — dark twin", () => {
    it.each([
        "dark:border-2",
        "dark:bg-cover",
        "dark:!bg-cover",
        "dark:bg-[url(/images/grid-dark.svg)]",
        "dark:bg-[image:var(--hero)]",
        "dark:bg-[image-set(url(/grid.svg)_1x,url(/grid@2x.svg)_2x)]",
        "dark:hover:bg-[url(/images/grid-dark.svg)]!",
        "dark:text-lg",
        "dark:!text-lg",
        "text-shadow-lg dark:text-shadow-none",
        "dark:text-shadow-sm",
        "dark:text-shadow-2xs",
        "dark:hover:text-shadow-md/50",
        "dark:shadow-md",
        "dark:ring-2",
        "dark:md:hover:border-x",
        "dark:text-lg/6",
        "dark:outline-dashed",
        "dark:stroke-2",
        "dark:from-50%",
        "dark:bg-center",
        "dark:border-solid",
        "dark:ring-offset-2",
        "dark:border-[3px]",
        "dark:text-[length:1rem]",
        "dark:bg-[image:url(/images/dark-grid.svg)]",
        "dark:bg-[url(/images/dark-grid.svg)]",
        "dark:bg-[image-set(url(/images/dark-grid.svg)_1x)]",
    ])("allows non-colour utility %s", (classes) => {
        const source = parseTsx("component.tsx", `<div className="${classes}" />`);
        expect(RULES.L4.checkTsx?.("component.tsx", source, context())).toEqual([]);
    });

    it.each([
        "dark:bg-white",
        "text-text dark:!bg-white",
        "text-text dark:bg-white!",
        "text-text dark:hover:!bg-white",
        "dark:bg-red-500",
        "dark:bg-[rgb(0,0,0)]",
        "dark:border-gray-700",
        "dark:text-slate-200",
        "dark:hover:bg-red-500",
        "dark:bg-cover-art",
        "dark:text-accent",
        "dark:text-shadow-red-500",
        "dark:text-shadow-accent",
        "dark:bg-[#fff]",
        "dark:bg-[#111]",
        "dark:bg-[url-colour]",
        "dark:bg-[linear-gradient(red,blue)]",
        "dark:bg-[radial-gradient(red,blue)]",
        "dark:bg-[conic-gradient(red,blue)]",
        "dark:bg-[repeating-linear-gradient(red,blue)]",
        "dark:bg-[linear-gradient(black,white)]",
        "dark:bg-[radial-gradient(black,white)]",
        "dark:bg-[conic-gradient(black,white)]",
        "dark:bg-[repeating-linear-gradient(black,white)]",
        "dark:bg-[repeating-radial-gradient(black,white)]",
        "dark:bg-[repeating-conic-gradient(black,white)]",
        "dark:ring-offset-red-500",
    ])("still flags colour utility %s", (classes) => {
        const source = parseTsx("component.tsx", `<div className="${classes}" />`);
        expect(RULES.L4.checkTsx?.("component.tsx", source, context())).toHaveLength(1);
    });

    it.each([
        ["dark:bg-slate-900", ["L4"]],
        ["dark:hover:bg-slate-900", ["L4"]],
        ["dark:focus:text-white", ["L4"]],
        ["dark:md:hover:border-x-red-500", ["L4"]],
        ["dark:focus-visible:ring-white", ["L4"]],
        ["hover:dark:bg-x", ["L4"]],
        ["md:dark:bg-x", ["L4"]],
        ["block dark:bg-x", ["L4"]],
        ["not-dark:bg-transparent", []],
        ["md:not-dark:bg-transparent", []],
        ["dark:flex", []],
        ["dark:hover:flex", []],
    ])("checks chained variants in %s", (classes, expected) => {
        const file = "component.tsx";
        const source = parseTsx(file, `<div className="${classes}" />`);
        const findings = RULES.L4.checkTsx?.(file, source, context());
        expect(findings?.map((finding) => finding.rule)).toEqual(expected);
    });

    it("catches every dark: colour utility", () => {
        expect(lines(check("L4", "L4-dark-twins/fail.tsx"))).toEqual([4, 5, 5]);
    });

    it("leaves a dark: variant that sets no colour alone", () => {
        expect(check("L4", "L4-dark-twins/pass.tsx")).toEqual([]);
    });
});

describe("L5 — raw control", () => {
    it.each([
        "multiple",
        "multiple={true}",
        "multiple={allowMultiple}",
        '{...{ multiple: true }} defaultValue={["A", "B"]}',
        "{...props}",
        "multiple={false} {...props}",
        "{...{ multiple: false, ...props }}",
        "{...{ [key]: true }}",
    ])("leaves a select with %s alone", (attribute) => {
        const file = "consumer.tsx";
        const source = parseTsx(file, `<select ${attribute} name="labels" />`);
        expect(RULES.L5.checkTsx?.(file, source, context())).toEqual([]);
    });

    it.each([
        "<select />",
        "<select multiple={false} />",
        '<select {...{ name: "labels" }} />',
        "<select {...{ multiple: false }} />",
        "<select {...props} multiple={false} />",
        '<select {...({ ...props, ["multiple"]: false } as const)} />',
    ])("recommends Select for %s", (jsx) => {
        const file = "consumer.tsx";
        const findings = RULES.L5.checkTsx?.(file, parseTsx(file, jsx), context());
        expect(findings?.[0]?.message).toBe(
            "raw <select> — use Select from @ayaka/design-system/react",
        );
    });

    it("catches all five intrinsic controls", () => {
        expect(lines(check("L5", "L5-raw-controls/fail.tsx"))).toEqual([4, 5, 6, 7, 8]);
    });

    it("leaves the capitalised primitives alone", () => {
        expect(check("L5", "L5-raw-controls/pass.tsx")).toEqual([]);
    });

    it("names the primitive to use instead", () => {
        expect(check("L5", "L5-raw-controls/fail.tsx")[0]?.message).toContain("Input");
    });

    it("does not recommend Input for a multiline textarea", () => {
        const finding = check("L5", "L5-raw-controls/fail.tsx").find(({ line }) => line === 6);
        expect(finding?.message).toContain("raw <textarea>");
        expect(finding?.message).not.toContain("use Input");
    });
});

describe("L6 — token hygiene", () => {
    it.each([
        ["@theme", []],
        [":root", ["--spacing is neither a schema token nor an extension"]],
    ])("checks the Tailwind spacing unit in %s", (selector, messages) => {
        const ctx = context();
        const css = postcss.parse(`${selector} { --spacing: 0.25rem; }`);
        expect(RULES.L6.checkCss?.(ctx.themeFile, css, ctx)).toEqual(
            messages.map((message) =>
                expect.objectContaining({ rule: "L6", message: expect.stringContaining(message) }),
            ),
        );
    });

    it.each([
        ["@theme { --*: initial; }", []],
        ["@theme inline { --*: initial; }", []],
        ["@theme { --color-*: initial; }", []],
        [":root { --*: initial; }", ["--* is neither a schema token nor an extension"]],
        ["@theme-other { --*: initial; }", ["--* is neither a schema token nor an extension"]],
        ["@theme { --*: unset; }", ["--* is neither a schema token nor an extension"]],
    ])("checks Tailwind resets in %s", (source, messages) => {
        const findings = RULES.L6.checkCss?.("src/app.css", postcss.parse(source), context());
        expect(findings).toEqual(
            messages.map((message) =>
                expect.objectContaining({ rule: "L6", message: expect.stringContaining(message) }),
            ),
        );
    });

    it.each(["@theme", "@theme inline", ":root"])(
        "allows Tailwind animation and effect namespaces only inside @theme (%s)",
        (selector) => {
            const declarations = {
                "animate-fade-in": "fade-in 0.3s ease-out",
                "tab-size-4": "4",
                "inset-shadow-sm": "inset 0 2px 4px rgb(0 0 0 / 0.05)",
                "drop-shadow-md": "0 3px 3px rgb(0 0 0 / 0.12)",
                "blur-xs": "4px",
                "perspective-near": "300px",
                "zoom-125": "125%",
                "aspect-video": "16 / 9",
            };
            const css = postcss.parse(`${selector} {
                ${Object.entries(declarations)
                    .map(([name, value]) => `--${name}: ${value};`)
                    .join("\n")}
            }`);
            expect(RULES.L6.checkCss?.("src/app.css", css, context())).toEqual(
                selector === ":root"
                    ? Object.keys(declarations).map((name) =>
                          expect.objectContaining({
                              rule: "L6",
                              message: expect.stringContaining(
                                  `--${name} is neither a schema token nor an extension`,
                              ),
                          }),
                      )
                    : [],
            );
        },
    );

    it.each(["@theme", "@theme inline", ":root"])(
        "allows Tailwind typography namespaces only inside @theme (%s)",
        (selector) => {
            const css = postcss.parse(`${selector} {
                --leading-tight: 1.25;
                --tracking-wide: 0.025em;
                --font-weight-book: 450;
            }`);
            const findings = RULES.L6.checkCss?.("src/app.css", css, context());
            expect(findings).toEqual(
                selector === ":root"
                    ? ["leading-tight", "tracking-wide", "font-weight-book"].map((name) =>
                          expect.objectContaining({
                              rule: "L6",
                              message: expect.stringContaining(
                                  `--${name} is neither a schema token nor an extension`,
                              ),
                          }),
                      )
                    : [],
            );
        },
    );

    it("protects schema tokens inside @theme while allowing Tailwind extensions", () => {
        const ctx = context();
        const tokens = ["text-xs", "font-sans", "ease-standard", "text-secondary"];
        const css = postcss.parse(`@theme {
            --text-xs: 2rem;
            --font-sans: serif;
            --ease-standard: linear;
            --text-secondary: red;
            --color-x-needle-tracker: red;
        }`);
        expect(RULES.L6.checkCss?.("src/app.css", css, ctx)).toEqual(
            tokens.map((name) => ({
                rule: "L6",
                file: "src/app.css",
                line: expect.any(Number),
                col: expect.any(Number),
                message: `schema token --${name} redefined in src/app.css — only ${ctx.themeFile} may set a schema token`,
            })),
        );
        expect(RULES.L6.checkCss?.(ctx.themeFile, css, ctx)).toEqual([]);
        expect(
            RULES.L6.checkCss?.(
                "src/app.css",
                postcss.parse("@theme { --color-x-needle-tracker: red; }"),
                ctx,
            ),
        ).toEqual([]);
    });

    it("allows Tailwind defaults inside @theme", () => {
        const css = postcss.parse(`@theme {
            --default-transition-duration: var(--motion-fast);
            --default-transition-timing-function: var(--ease-standard);
            --default-font-family: var(--font-sans);
            --default-font-feature-settings: normal;
            --default-font-variation-settings: normal;
            --default-mono-font-family: var(--font-mono);
            --default-mono-font-feature-settings: normal;
            --default-mono-font-variation-settings: normal;
        }`);
        expect(RULES.L6.checkCss?.("src/app.css", css, context())).toEqual([]);
    });

    it("flags a Tailwind default declared outside @theme", () => {
        const css = postcss.parse(":root { --default-transition-duration: var(--motion-fast); }");
        expect(RULES.L6.checkCss?.("src/app.css", css, context())).toEqual([
            expect.objectContaining({
                rule: "L6",
                message: expect.stringContaining(
                    "--default-transition-duration is neither a schema token nor an extension",
                ),
            }),
        ]);
    });

    it("catches an unprefixed property, a redefined schema token and an --x- collision", () => {
        const findings = check("L6", "L6-token-hygiene/fail.css");
        expect(lines(findings)).toEqual([2, 3, 4, 5]);
        expect(findings[0]?.message).toContain("neither a schema token nor an extension");
        expect(findings[1]?.message).toContain("redefined");
        expect(findings[2]?.message).toContain("duplicates the schema role");
    });

    /* --x-bg-elevated is in the fixture because bg-elevated was added to the
     * schema AFTER this rule was written. Nothing about L6 was touched to make
     * it fire: the collision set is read from tokens/schema.json, so a token
     * promoted tomorrow is protected from being shadowed today. */
    it("flags a role added to the schema after the rule was written", () => {
        const findings = check("L6", "L6-token-hygiene/fail.css");
        const collision = findings.find((finding) => finding.line === 5);
        expect(collision?.message).toContain("--x-bg-elevated duplicates the schema role");
        expect(collision?.message).toContain("bg-elevated");
    });

    /* The example above proves one token. This proves the mechanism: EVERY
     * name in the schema is protected, so nobody has to remember to extend a
     * list when they add a role. */
    it("protects every schema role from being shadowed by an --x- name", () => {
        for (const token of Object.keys(schema.tokens)) {
            const css = `.probe { --${schema.extensionPrefix}${token}: 0; }`;
            const findings =
                RULES.L6.checkCss?.(
                    "src/app.css",
                    postcss.parse(css, { from: "src/app.css" }),
                    context(),
                ) ?? [];
            expect(
                findings.map((finding) => finding.message),
                token,
            ).toEqual([expect.stringContaining(`duplicates the schema role "${token}"`)]);
        }
    });

    it("passes --x- extensions that name nothing the schema already has", () => {
        expect(check("L6", "L6-token-hygiene/pass.css")).toEqual([]);
    });

    /* The theme file may set schema tokens and declare extensions; it may still
     * not invent an unprefixed property or an --x- name that shadows a role. */
    it("lets the theme file set schema tokens but not invent names", () => {
        const findings = check(
            "L6",
            "L6-token-hygiene/theme.css",
            "src/styles/theme.css",
            "src/styles/theme.css",
        );
        expect(lines(findings)).toEqual([4, 5]);
        expect(findings[0]?.message).toContain("duplicates the schema role");
        expect(findings[1]?.message).toContain("neither a schema token nor an extension");
    });
});

describe("L7 — z-index literal", () => {
    it.each([
        ["z-[var(--z-modal)]", 0],
        ["z-[60]", 1],
        ["z-50", 1],
        ["z-[-1]", 1],
        ["z-[999]", 1],
        ["md:z-10", 1],
        ["-z-10", 1],
        ["hover:z-[5]", 1],
        ["group-[.z-50]:z-modal", 0],
        ["group-[&:has([data-layer='.z-50'])]:z-modal", 0],
        ["group-[&[data-layer=']'].z-50]:z-modal", 0],
        ["group-[.z-50]:md:z-[60]", 1],
        ["md:z-50", 1],
        ["translate-z-4 z-modal", 0],
        ["rotate-z-45", 0],
        ["scale-z-50", 0],
    ])("reports literal z-index utilities in %s", (classes, count) => {
        const file = "consumer.tsx";
        const source = parseTsx(file, `<div className="${classes}" />`);
        expect(RULES.L7.checkTsx?.(file, source, context())).toHaveLength(count);
    });

    it("catches an arbitrary and a numeric z utility", () => {
        expect(lines(check("L7", "L7-z-index/fail.tsx"))).toEqual([4, 5]);
    });

    it("catches a numeric z-index declaration", () => {
        expect(lines(check("L7", "L7-z-index/fail.css"))).toEqual([2]);
    });

    it.each(["Z-INDEX", "Z-Index"])("catches a numeric %s declaration", (property) => {
        const css = postcss.parse(`.toolbar { ${property}: 9999 }`);
        expect(RULES.L7.checkCss?.("consumer.css", css, context())).toEqual([
            expect.objectContaining({ rule: "L7" }),
        ]);
    });

    it.each([
        ["z-50", "z-50"],
        ["fixed z-[9999]", "z-[9999]"],
        ["[&_.z-50]:z-[60]", "z-[60]"],
    ])("reports the numeric utility in @apply %s", (params, utility) => {
        const file = "consumer.css";
        const css = postcss.parse(`\n.support-widget { @apply ${params}; }`);
        expect(RULES.L7.checkCss?.(file, css, context())).toEqual([
            {
                rule: "L7",
                file,
                line: 2,
                col: 19,
                message: `${utility} — stacking numbers belong to the layer tokens — use z-raised, z-overlay, z-modal or z-toast (or var(--z-modal) in CSS)`,
            },
        ]);
    });

    it("ignores a numeric class in an @apply arbitrary variant selector", () => {
        const css = postcss.parse(".widget { @apply [&_.z-50]:z-modal; }");
        expect(RULES.L7.checkCss?.("consumer.css", css, context())).toEqual([]);
    });

    it.each([
        ["consumer.css", "z-modal"],
        ["src/styles/theme.css", "z-[9999]"],
    ])("allows @apply in %s with %s", (file, params) => {
        const css = postcss.parse(`.support-widget { @apply ${params}; }`);
        expect(RULES.L7.checkCss?.(file, css, context())).toEqual([]);
    });

    it("passes the layer tokens in both languages", () => {
        expect(check("L7", "L7-z-index/pass.tsx")).toEqual([]);
        expect(check("L7", "L7-z-index/pass.css")).toEqual([]);
    });
});

describe("the rule registry", () => {
    it("registers each rule under its own id, with a description and a check", () => {
        for (const [id, rule] of Object.entries(RULES)) {
            expect(rule.id).toBe(id);
            expect(rule.description.length).toBeGreaterThan(0);
            expect(Boolean(rule.checkTsx) || Boolean(rule.checkCss)).toBe(true);
        }
    });
});

it("L6 treats promoted x-glass tokens as schema before considering extensions", () => {
    const css = postcss.parse(":root { --x-glass-fill: oklch(1 0 0 / 0.5); }");
    expect(RULES.L6.checkCss?.("src/panel.css", css, context())).toMatchObject([
        { rule: "L6", message: expect.stringContaining("only src/styles/theme.css") },
    ]);
    expect(RULES.L6.checkCss?.("src/styles/theme.css", css, context())).toEqual([]);
});
