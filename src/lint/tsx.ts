import ts from "typescript";
import { ConfigError } from "./config.js";
import type { RuleContext, RuleFinding, RuleId } from "./types.js";

/**
 * Parse a TS/TSX file for linting.
 *
 * `setParentNodes` is on because several rules need to ask what encloses a
 * node. No type information is built: every rule here is syntactic, and a
 * consumer's CI should not pay for a full program to be told it wrote a hex
 * colour.
 */
export function parseTsx(file: string, text: string): ts.SourceFile {
    const scriptKind = /\.(?:ts|mts|cts)$/i.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.TSX;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind);
    // TypeScript 5.9 attaches diagnostics to the recovery tree but omits them
    // from the public SourceFile type. Read them without building a program.
    const [diagnostic] = (
        source as ts.SourceFile & { parseDiagnostics: readonly ts.DiagnosticWithLocation[] }
    ).parseDiagnostics;
    if (diagnostic) {
        const { line, col } = positionAt(source, diagnostic.start);
        const language = scriptKind === ts.ScriptKind.TS ? "TypeScript" : "TSX";
        // Diagnostic messages can contain source text.
        throw new ConfigError(`${file}:${line}:${col} invalid ${language} syntax`);
    }
    return source;
}

export interface Position {
    line: number;
    col: number;
}

/** 1-based line and column of an absolute offset. */
export function positionAt(source: ts.SourceFile, offset: number): Position {
    const { line, character } = source.getLineAndCharacterOfPosition(offset);
    return { line: line + 1, col: character + 1 };
}

/** Every node in the tree, in source order. */
export function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
    const stack = [node];
    const children: ts.Node[] = [];
    for (let current = stack.pop(); current !== undefined; current = stack.pop()) {
        visit(current);
        current.forEachChild((child) => {
            children.push(child);
        });
        // Push right to left so the stack visits the leftmost child first.
        for (const child of children.reverse()) stack.push(child);
        children.length = 0;
    }
}

// TypeScript/Babel JSX named entities (HTML4 plus apos), not the HTML5 table.
const JSX_NAMED_ENTITIES = new Map(
    [
        "quot=34 amp=38 apos=39 lt=60 gt=62 nbsp=160 iexcl=161 cent=162 pound=163 curren=164 yen=165 brvbar=166",
        "sect=167 uml=168 copy=169 ordf=170 laquo=171 not=172 shy=173 reg=174 macr=175 deg=176 plusmn=177 sup2=178",
        "sup3=179 acute=180 micro=181 para=182 middot=183 cedil=184 sup1=185 ordm=186 raquo=187 frac14=188 frac12=189 frac34=190",
        "iquest=191 Agrave=192 Aacute=193 Acirc=194 Atilde=195 Auml=196 Aring=197 AElig=198 Ccedil=199 Egrave=200 Eacute=201 Ecirc=202",
        "Euml=203 Igrave=204 Iacute=205 Icirc=206 Iuml=207 ETH=208 Ntilde=209 Ograve=210 Oacute=211 Ocirc=212 Otilde=213 Ouml=214",
        "times=215 Oslash=216 Ugrave=217 Uacute=218 Ucirc=219 Uuml=220 Yacute=221 THORN=222 szlig=223 agrave=224 aacute=225 acirc=226",
        "atilde=227 auml=228 aring=229 aelig=230 ccedil=231 egrave=232 eacute=233 ecirc=234 euml=235 igrave=236 iacute=237 icirc=238",
        "iuml=239 eth=240 ntilde=241 ograve=242 oacute=243 ocirc=244 otilde=245 ouml=246 divide=247 oslash=248 ugrave=249 uacute=250",
        "ucirc=251 uuml=252 yacute=253 thorn=254 yuml=255 OElig=338 oelig=339 Scaron=352 scaron=353 Yuml=376 fnof=402 circ=710",
        "tilde=732 Alpha=913 Beta=914 Gamma=915 Delta=916 Epsilon=917 Zeta=918 Eta=919 Theta=920 Iota=921 Kappa=922 Lambda=923",
        "Mu=924 Nu=925 Xi=926 Omicron=927 Pi=928 Rho=929 Sigma=931 Tau=932 Upsilon=933 Phi=934 Chi=935 Psi=936",
        "Omega=937 alpha=945 beta=946 gamma=947 delta=948 epsilon=949 zeta=950 eta=951 theta=952 iota=953 kappa=954 lambda=955",
        "mu=956 nu=957 xi=958 omicron=959 pi=960 rho=961 sigmaf=962 sigma=963 tau=964 upsilon=965 phi=966 chi=967",
        "psi=968 omega=969 thetasym=977 upsih=978 piv=982 ensp=8194 emsp=8195 thinsp=8201 zwnj=8204 zwj=8205 lrm=8206 rlm=8207",
        "ndash=8211 mdash=8212 lsquo=8216 rsquo=8217 sbquo=8218 ldquo=8220 rdquo=8221 bdquo=8222 dagger=8224 Dagger=8225 bull=8226 hellip=8230",
        "permil=8240 prime=8242 Prime=8243 lsaquo=8249 rsaquo=8250 oline=8254 frasl=8260 euro=8364 image=8465 weierp=8472 real=8476 trade=8482",
        "alefsym=8501 larr=8592 uarr=8593 rarr=8594 darr=8595 harr=8596 crarr=8629 lArr=8656 uArr=8657 rArr=8658 dArr=8659 hArr=8660",
        "forall=8704 part=8706 exist=8707 empty=8709 nabla=8711 isin=8712 notin=8713 ni=8715 prod=8719 sum=8721 minus=8722 lowast=8727",
        "radic=8730 prop=8733 infin=8734 ang=8736 and=8743 or=8744 cap=8745 cup=8746 int=8747 there4=8756 sim=8764 cong=8773",
        "asymp=8776 ne=8800 equiv=8801 le=8804 ge=8805 sub=8834 sup=8835 nsub=8836 sube=8838 supe=8839 oplus=8853 otimes=8855",
        "perp=8869 sdot=8901 lceil=8968 rceil=8969 lfloor=8970 rfloor=8971 lang=9001 rang=9002 loz=9674 spades=9824 clubs=9827 hearts=9829",
        "diams=9830",
    ]
        .join(" ")
        .split(" ")
        .map((entry): [string, number] => {
            const separator = entry.indexOf("=");
            return [entry.slice(0, separator), Number(entry.slice(separator + 1))];
        }),
);

/** Map decoded UTF-16 units back to the source, including expanded entities. */
function decodeJsxAttribute(text: string): { text: string; offsets: number[] } {
    let decoded = "";
    const offsets: number[] = [];
    for (const match of text.matchAll(/&(?:#(\d+)|#x([\da-fA-F]+)|(\w+));|[^&]+|&/g)) {
        const raw = match[0];
        const [, decimal, hex, name] = match;
        const codePoint = decimal
            ? Number.parseInt(decimal, 10)
            : hex
              ? Number.parseInt(hex, 16)
              : JSX_NAMED_ENTITIES.get(name ?? "");
        const value =
            codePoint !== undefined && codePoint >= 0 && codePoint <= 0x10ffff
                ? String.fromCodePoint(codePoint)
                : raw;
        for (let i = 0; i < value.length; i++) {
            offsets.push(match.index + (value === raw ? i : 0));
        }
        decoded += value;
    }
    return { text: decoded, offsets };
}

/** Map the compiler's cooked template text back to its raw UTF-16 offsets. */
function templateOffsets(raw: string): number[] {
    const offsets: number[] = [];
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, false);
    // Keep each escape together so the scanner can tell how many units it emits.
    for (const match of raw.matchAll(
        /\\(?:u\{[\da-fA-F]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|[0-3][0-7]{0,2}|[4-7][0-7]?|\r\n|.)?|\r\n|[^\\\r]+|\r/gs,
    )) {
        const chunk = match[0];
        if (chunk.startsWith("\\")) {
            scanner.setText(`\`${chunk}`);
            scanner.scan();
            for (let i = 0; i < scanner.getTokenValue().length; i++) offsets.push(match.index);
        } else {
            const length = chunk === "\r\n" ? 1 : chunk.length;
            for (let i = 0; i < length; i++) offsets.push(match.index + i);
        }
    }
    offsets.push(raw.length);
    return offsets;
}

/**
 * Every string the source spells out: a quoted literal, a bare template, and
 * each fixed chunk of a template with substitutions.
 *
 * Class names are the reason this is not restricted to `className` attributes.
 * A variant table built with `cva()`, a `cn()` call, a constant at the top of
 * the file — all of them hold class strings that never appear inside a JSX
 * attribute, and a rule that only looked at attributes would pass every one of
 * them.
 */
export function forEachStringLiteral(
    source: ts.SourceFile,
    visit: (text: string, start: number, offsets?: readonly number[]) => void,
    prepareTemplate?: (text: string) => string,
): void {
    const preparedChunks = new WeakMap<ts.TemplateLiteralToken, string>();
    walk(source, (node) => {
        if (prepareTemplate && ts.isTemplateExpression(node)) {
            const chunks = [node.head, ...node.templateSpans.map((span) => span.literal)];
            // Represent each substitution as opaque content during preparation.
            const prepared = prepareTemplate(chunks.map((chunk) => chunk.text).join("\uFFFC"));
            let start = 0;
            for (const chunk of chunks) {
                const end = start + chunk.text.length;
                preparedChunks.set(chunk, prepared.slice(start, end));
                start = end + 1;
            }
        } else if (ts.isTemplateLiteralToken(node)) {
            const raw = node.rawText;
            const offsets =
                raw !== undefined && raw.length !== node.text.length
                    ? templateOffsets(raw)
                    : undefined;
            const text = preparedChunks.get(node) ?? prepareTemplate?.(node.text) ?? node.text;
            visit(text, node.getStart() + 1, offsets);
        } else if (ts.isStringLiteral(node)) {
            if (ts.isJsxAttribute(node.parent)) {
                const { text, offsets } = decodeJsxAttribute(node.text);
                visit(prepareTemplate?.(text) ?? text, node.getStart() + 1, offsets);
            } else {
                visit(prepareTemplate?.(node.text) ?? node.text, node.getStart() + 1);
            }
        }
    });
}

/**
 * Report every match of `pattern` in every string literal of the file.
 * `prepare` must preserve length so diagnostic offsets stay valid.
 * `acrossTemplateSpans` applies preparation to the whole template before
 * matching each fixed chunk at its original source location.
 */
export function findInStringLiterals(
    file: string,
    source: ts.SourceFile,
    rule: RuleId,
    pattern: RegExp,
    message: (match: string) => string,
    prepare: (text: string) => string = (text) => text,
    { acrossTemplateSpans = false } = {},
): RuleFinding[] {
    const findings: RuleFinding[] = [];
    forEachStringLiteral(
        source,
        (text, start, offsets) => {
            // A fresh RegExp per string: a shared /g/ instance carries lastIndex
            // between calls and would skip roughly half the matches.
            for (const match of (acrossTemplateSpans ? text : prepare(text)).matchAll(
                new RegExp(pattern.source, `${pattern.flags}g`),
            )) {
                const index = match.index ?? 0;
                const offset = offsets?.[index] ?? index;
                findings.push({
                    rule,
                    file,
                    ...positionAt(source, Math.min(start + offset, source.text.length)),
                    message: message(match[0]),
                });
            }
        },
        acrossTemplateSpans ? prepare : undefined,
    );
    return findings;
}

/** Is this the one file allowed to declare and redefine schema tokens? */
export function isThemeFile(file: string, context: RuleContext): boolean {
    return file === context.themeFile;
}
