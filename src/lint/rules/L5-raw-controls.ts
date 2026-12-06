import ts from "typescript";
import { positionAt, walk } from "../tsx.js";
import type { Rule, RuleFinding } from "../types.js";

/** The intrinsic elements the package ships a primitive for. */
const RAW_CONTROLS: Record<string, string> = {
    button: "Button or IconButton",
    input: "Input",
    select: "Select",
    dialog: "Dialog",
};

function unwrap(expression: ts.Expression): ts.Expression {
    while (
        ts.isParenthesizedExpression(expression) ||
        ts.isAsExpression(expression) ||
        ts.isSatisfiesExpression(expression) ||
        ts.isNonNullExpression(expression)
    ) {
        expression = expression.expression;
    }
    return expression;
}

// Undefined leaves the preceding value in place. False definitely disables
// multiple selection, while true includes values we cannot resolve syntactically.
function spreadMultiple(expression: ts.Expression): boolean | undefined {
    const value = unwrap(expression);
    if (!ts.isObjectLiteralExpression(value)) return true;

    let multiple: boolean | undefined;
    for (const property of value.properties) {
        if (ts.isSpreadAssignment(property)) {
            multiple = spreadMultiple(property.expression) ?? multiple;
            continue;
        }
        const name = property.name;
        if (ts.isComputedPropertyName(name)) {
            const key = unwrap(name.expression);
            if (!ts.isStringLiteralLike(key)) {
                multiple = true;
                continue;
            }
            if (key.text !== "multiple") continue;
        } else if (name.text !== "multiple") {
            continue;
        }
        multiple =
            !ts.isPropertyAssignment(property) ||
            unwrap(property.initializer).kind !== ts.SyntaxKind.FalseKeyword;
    }
    return multiple;
}

function mayAllowMultiple(attributes: ts.JsxAttributes): boolean {
    let multiple = false;
    for (const attribute of attributes.properties) {
        if (ts.isJsxSpreadAttribute(attribute)) {
            multiple = spreadMultiple(attribute.expression) ?? multiple;
        } else if (attribute.name.getText() === "multiple") {
            const initializer = attribute.initializer;
            const value =
                initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
            multiple = !value || unwrap(value).kind !== ts.SyntaxKind.FalseKeyword;
        }
    }
    return multiple;
}

/**
 * L5 — controls come from the package.
 *
 * A raw control is where hand-rolled focus rings, ad-hoc heights and missing
 * aria labels get in. Lowercase tags only: `<Button>` is the primitive, and
 * `<button>` is the thing it replaces.
 */
export const L5: Rule = {
    id: "L5",
    description: "raw control element instead of a primitive",

    checkTsx(file: string, source: ts.SourceFile): RuleFinding[] {
        const findings: RuleFinding[] = [];
        walk(source, (node) => {
            if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
            const tag = node.tagName;
            // An intrinsic element is a lowercase identifier; anything else is a
            // component reference and none of this rule's business.
            if (!ts.isIdentifier(tag)) return;
            const name = tag.text;
            // Select is single-choice. Keep the native control if multiple selection may be enabled.
            if (name === "select" && mayAllowMultiple(node.attributes)) return;

            const replacement = RAW_CONTROLS[name];
            const guidance =
                name === "textarea"
                    ? "keep the textarea for multiline input and request a design review"
                    : replacement && `use ${replacement} from @ayaka/design-system/react`;
            if (!guidance) return;
            findings.push({
                rule: "L5",
                file,
                ...positionAt(source, node.getStart()),
                message: `raw <${name}> — ${guidance}`,
            });
        });
        return findings;
    },
};
