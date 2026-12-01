import { jsx as _jsx } from "react/jsx-runtime";
import { cn } from "./cn.js";
/**
 * Written out in full: Tailwind finds a class by scanning for the whole
 * string, so a template like `bg-${slot}` would never be generated.
 */
const FILL = {
    "chart-1": "bg-chart-1",
    "chart-2": "bg-chart-2",
    "chart-3": "bg-chart-3",
    "chart-4": "bg-chart-4",
    "chart-5": "bg-chart-5",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
    info: "bg-info",
    neutral: "bg-text-tertiary",
};
/** A bar for a value of zero would be indistinguishable from none; keep a hairline. */
const MIN_VISIBLE_PERCENT = 4;
function height(value, max) {
    const safe = Number.isFinite(value) && value > 0 ? value : 0;
    if (safe === 0 || max <= 0)
        return 0;
    return Math.max(MIN_VISIBLE_PERCENT, Math.min(100, (safe / max) * 100));
}
const SLOT_CLASSES = "flex h-full min-w-0 flex-1 items-end";
function Bar({ percent, fill, label }) {
    // Keep spacing inside each slot so even subpixel slots fit the window.
    const bar = (_jsx("div", { className: cn("rounded-sm", fill), style: { height: `${percent}%`, width: "calc(100% - min(1px, 50%))" } }));
    return label === undefined ? (_jsx("div", { className: SLOT_CLASSES, children: bar })) : (_jsx("div", { role: "img", "aria-label": label, className: SLOT_CLASSES, children: bar }));
}
/** A fixed-height strip of bars for the last N samples, with no axes. */
export function MiniBars({ values, max, series = "chart-1", labels, className, ...props }) {
    const ceiling = max !== undefined && Number.isFinite(max)
        ? max
        : values.reduce((largest, value) => (Number.isFinite(value) ? Math.max(largest, value) : largest), 0);
    const named = labels !== undefined;
    // A window of samples has no ids; the position in it is the identity.
    const bars = Array.from({ length: values.length }, (_, position) => ({
        id: position,
        percent: height(values[position] ?? 0, ceiling),
        label: labels?.[position],
    }));
    return (_jsx("div", { "data-ds-chart": "mini-bars", role: named ? "group" : undefined, "aria-hidden": named ? undefined : true, className: cn("flex h-6 min-w-0 items-end overflow-hidden", className), ...props, children: bars.map((bar) => (_jsx(Bar, { percent: bar.percent, fill: FILL[series], label: bar.label }, bar.id))) }));
}
