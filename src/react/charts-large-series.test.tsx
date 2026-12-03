// @vitest-environment jsdom

import { act, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MiniBars } from "./MiniBars.js";
import { Sparkline } from "./Sparkline.js";

const HOUR_AT_60_HZ = 60 * 60 * 60;

afterEach(() => vi.unstubAllGlobals());

describe("large chart series", () => {
    it("scales a Sparkline to its minimum and maximum without an explicit domain", () => {
        const points = Array.from({ length: HOUR_AT_60_HZ }, (_, i) => i % 100);
        const markup = renderToStaticMarkup(<Sparkline points={points} />);
        const path = markup.match(/ d="([^"]*)"/)?.[1];
        expect(path).toMatch(/^M1\.00 23\.00/);
        expect(path).toMatch(/L99\.00 1\.00$/);
        expect(path?.match(/[ML]/g)).toHaveLength(HOUR_AT_60_HZ);
    });

    it("preserves a spike in the newest sample when an hour of MiniBars is 200 px wide", () => {
        const values = Array<number>(HOUR_AT_60_HZ).fill(0);
        values[HOUR_AT_60_HZ - 1] = 10;
        const markup = renderToStaticMarkup(<MiniBars values={values} style={{ width: 200 }} />);
        const heights = [...markup.matchAll(/style="height:(\d+)%/g)].map((match) =>
            Number(match[1]),
        );
        expect(heights).toHaveLength(200);
        expect(heights.slice(0, -1)).toEqual(Array(199).fill(0));
        expect(heights.at(-1)).toBe(100);
    });

    it("rebuckets to the measured content width and keeps the peaks' labels", () => {
        let resize: (width: number) => void = () => {
            throw new Error("MiniBars did not observe its width");
        };
        vi.stubGlobal(
            "ResizeObserver",
            class extends ResizeObserver {
                constructor(callback: (entries: { contentRect: DOMRect }[]) => void) {
                    super(() => {});
                    resize = (width) => callback([{ contentRect: new DOMRect(0, 0, width, 24) }]);
                }
            },
        );

        const { getAllByRole } = render(
            <MiniBars values={[0, 9, 1, 3, 0]} labels={["a", "b", "c", "d", "e"]} />,
        );
        act(() => resize(2.5));
        expect(getAllByRole("img").map((bar) => bar.getAttribute("aria-label"))).toEqual([
            "b",
            "d",
        ]);
        act(() => resize(5));
        expect(getAllByRole("img")).toHaveLength(5);
    });
});
