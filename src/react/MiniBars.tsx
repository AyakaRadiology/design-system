import { type HTMLAttributes, useCallback, useState } from "react";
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
// Bound the initial render when a responsive width has yet to be measured.
const INITIAL_WIDTH = 200;

export interface MiniBarsProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
    /** Oldest first, newest on the right. Missing, negative and non-finite values count as 0. */
    values: readonly number[];
    /** The value a full-height bar stands for. Absent or non-finite: use the largest finite value. */
    max?: number;
    /** Fill: a chart colour for a series, or a status colour for a state. */
    series?: ChartSlot | Status;
    /** One accessible name per sample. A bucket uses the first peak's label. */
    labels?: readonly string[];
}

function height(value: number, max: number): number {
    if (value === 0 || max <= 0) return 0;
    return Math.max(MIN_VISIBLE_PERCENT, Math.min(100, (value / max) * 100));
}

const SLOT_CLASSES = "flex h-full min-w-0 flex-1 items-end";

function Bar({ percent, fill, label }: { percent: number; fill: string; label?: string }) {
    // Keep spacing inside each slot, leaving at least one pixel for the bar.
    const bar = (
        <div
            className={cn("rounded-sm", fill)}
            style={{ height: `${percent}%`, width: "max(1px, calc(100% - 1px))" }}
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
    dir = "ltr",
    ...props
}: MiniBarsProps) {
    const [width, setWidth] = useState<number>();
    const observeWidth = useCallback((node: HTMLDivElement | null) => {
        if (!node) return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry) setWidth(Math.floor(entry.contentRect.width));
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const inlineWidth = props.style?.width;
    const availableWidth = width ?? (typeof inlineWidth === "number" ? inlineWidth : INITIAL_WIDTH);
    const count = Math.min(values.length, Math.max(0, Math.floor(availableWidth)));

    let start = 0;
    let largest = 0;
    const buckets = Array.from({ length: count }, (_, position) => {
        const end = Math.floor(((position + 1) * values.length) / count);
        let value = 0;
        let peak = start;
        for (let index = start; index < end; index++) {
            const sample = values[index] ?? 0;
            if (Number.isFinite(sample) && sample > value) {
                value = sample;
                peak = index;
            }
        }
        start = end;
        largest = Math.max(largest, value);
        return { id: position, value, label: labels?.[peak] };
    });
    const ceiling = max !== undefined && Number.isFinite(max) ? max : largest;
    const named = labels !== undefined;
    return (
        <div
            data-ds-chart="mini-bars"
            dir={dir}
            role={named ? "group" : undefined}
            aria-hidden={named ? undefined : true}
            className={cn("flex h-6 min-w-0 items-end overflow-hidden", className)}
            {...props}
            ref={observeWidth}
        >
            {buckets.map((bar) => (
                <Bar
                    key={bar.id}
                    percent={height(bar.value, ceiling)}
                    fill={FILL[series]}
                    label={bar.label}
                />
            ))}
        </div>
    );
}
