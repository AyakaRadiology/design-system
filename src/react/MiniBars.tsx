import type { HTMLAttributes } from "react";
import type { ChartSlot } from "./chart.js";
import { cn } from "./cn.js";
import type { Status } from "./StatusPill.js";

/**
 * Written out in full: Tailwind finds a class by scanning for the whole
 * string, so a template like `bg-${slot}` would never be generated.
 */
const FILL: Record<ChartSlot | Status, string> = {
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

export interface MiniBarsProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
    /** Oldest first, newest on the right. Missing, negative and non-finite values count as 0. */
    values: readonly number[];
    /** The value a full-height bar stands for. Absent or non-finite: use the largest finite value. */
    max?: number;
    /** Fill: a chart colour for a series, or a status colour for a state. */
    series?: ChartSlot | Status;
    /** One accessible name per bar, e.g. "14:00: 12 ms". Without them the strip is decorative. */
    labels?: readonly string[];
}

function height(value: number, max: number): number {
    const safe = Number.isFinite(value) && value > 0 ? value : 0;
    if (safe === 0 || max <= 0) return 0;
    return Math.max(MIN_VISIBLE_PERCENT, Math.min(100, (safe / max) * 100));
}

const SLOT_CLASSES = "flex h-full min-w-0 flex-1 items-end";

function Bar({ percent, fill, label }: { percent: number; fill: string; label?: string }) {
    // Keep spacing inside each slot so even subpixel slots fit the window.
    const bar = (
        <div
            className={cn("rounded-sm", fill)}
            style={{ height: `${percent}%`, width: "calc(100% - min(1px, 50%))" }}
        />
    );
    return label === undefined ? (
        <div className={SLOT_CLASSES}>{bar}</div>
    ) : (
        <div role="img" aria-label={label} className={SLOT_CLASSES}>
            {bar}
        </div>
    );
}

/** A fixed-height strip of bars for the last N samples, with no axes. */
export function MiniBars({
    values,
    max,
    series = "chart-1",
    labels,
    className,
    ...props
}: MiniBarsProps) {
    const ceiling =
        max !== undefined && Number.isFinite(max)
            ? max
            : values.reduce(
                  (largest, value) => (Number.isFinite(value) ? Math.max(largest, value) : largest),
                  0,
              );
    const named = labels !== undefined;
    // A window of samples has no ids; the position in it is the identity.
    const bars = Array.from({ length: values.length }, (_, position) => ({
        id: position,
        percent: height(values[position] ?? 0, ceiling),
        label: labels?.[position],
    }));
    return (
        <div
            data-ds-chart="mini-bars"
            role={named ? "group" : undefined}
            aria-hidden={named ? undefined : true}
            className={cn("flex h-6 min-w-0 items-end overflow-hidden", className)}
            {...props}
        >
            {bars.map((bar) => (
                <Bar key={bar.id} percent={bar.percent} fill={FILL[series]} label={bar.label} />
            ))}
        </div>
    );
}
