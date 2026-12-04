// @vitest-environment jsdom
import { readFile } from "node:fs/promises";
import { URL } from "node:url";
import { render, screen } from "@testing-library/react";
import { chromium } from "playwright";
import { renderToStaticMarkup } from "react-dom/server";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";
import { CHART_SLOTS, MiniBars, Sparkline } from "./index.js";

function d(container: HTMLElement, series: "primary" | "comparison") {
    return container.querySelector(`[data-ds-series="${series}"]`)?.getAttribute("d");
}

describe("Sparkline", () => {
    it("keeps its drawing space when a viewBox prop is forwarded", () => {
        const { container } = render(<Sparkline points={[1, 2, 3]} viewBox="0 0 10 10" />);
        expect(container.querySelector("svg")).toHaveAttribute("viewBox", "0 0 100 24");
    });

    it("draws the points left to right, low values at the bottom", () => {
        const { container } = render(<Sparkline points={[0, 10]} />);
        expect(d(container, "primary")).toBe("M1.00 23.00L99.00 1.00");
    });

    it("is named by its label and hidden without one", () => {
        const { rerender } = render(<Sparkline points={[1, 2]} label="Latency, last hour" />);
        expect(screen.getByRole("img", { name: "Latency, last hour" })).toBeInTheDocument();
        rerender(<Sparkline points={[1, 2]} />);
        expect(screen.queryByRole("img")).toBeNull();
    });

    it("puts the comparison on the same scale in the second chart colour", () => {
        const { container } = render(<Sparkline points={[0, 5]} comparison={[10, 5]} />);
        // 10 is the shared maximum, so the comparison starts at the top.
        expect(d(container, "comparison")).toBe("M1.00 1.00L99.00 12.00");
        expect(container.querySelector('[data-ds-series="comparison"]')).toHaveClass(
            "text-chart-2",
        );
        expect(container.querySelector('[data-ds-series="primary"]')).toHaveClass("text-chart-1");
    });

    it("honours an explicit domain and clamps what falls outside it", () => {
        const { container } = render(<Sparkline points={[-5, 50, 200]} domain={[0, 100]} />);
        expect(d(container, "primary")).toBe("M1.00 23.00L50.00 12.00L99.00 1.00");
    });

    it("leaves a gap at a non-finite value instead of drawing a false line", () => {
        const { container } = render(<Sparkline points={[0, 0, Number.NaN, 10, 10]} />);
        expect(d(container, "primary")).toBe("M1.00 23.00L25.50 23.00M74.50 1.00L99.00 1.00");
    });

    it("draws both isolated primary samples when a comparison is present", () => {
        const { container } = render(
            <Sparkline points={[8, Number.NaN, 32]} comparison={[20, 20, 20]} />,
        );
        expect(d(container, "primary")).toBe("M1.00 23.00h0M99.00 1.00h0");
        expect(container.querySelector('[data-ds-series="primary"]')).toHaveAttribute(
            "stroke-linecap",
            "round",
        );
        expect(d(container, "comparison")).toBe("M1.00 12.00L50.00 12.00L99.00 12.00");
    });

    it("centres a flat series and draws nothing for no data", () => {
        const flat = render(<Sparkline points={[3, 3, 3]} />);
        expect(d(flat.container, "primary")).toBe("M1.00 12.00L50.00 12.00L99.00 12.00");
        const none = render(<Sparkline points={[]} />);
        expect(d(none.container, "primary")).toBe("");
    });
});

describe("MiniBars", () => {
    const heights = (container: HTMLElement) =>
        [...container.querySelectorAll<HTMLElement>('[data-ds-chart="mini-bars"] > div > div')].map(
            (bar) => bar.style.height,
        );

    it("places the newest bar on the right inside an RTL container", async () => {
        const markup = renderToStaticMarkup(
            <div dir="rtl">
                <MiniBars values={[1, 8]} />
            </div>,
        );
        const fixture = document.createElement("template");
        fixture.innerHTML = markup;
        const classes = [...fixture.content.querySelectorAll("[class]")].flatMap((element) => [
            ...element.classList,
        ]);
        const theme = await readFile(new URL(import.meta.resolve("tailwindcss/theme.css")), "utf8");
        const utilities = await compile(`${theme}\n@tailwind utilities;`);
        const browser = await chromium.launch();
        try {
            const page = await browser.newPage();
            await page.setContent(`<!doctype html>${markup}`);
            await page.addStyleTag({ content: utilities.build(classes) });
            const [older, newer] = await page
                .locator('[data-ds-chart="mini-bars"] > div > div')
                .evaluateAll((bars) =>
                    bars.map((bar) => {
                        const { x, height } = bar.getBoundingClientRect();
                        return { x, height };
                    }),
                );
            if (!older || !newer) throw new Error("Expected two MiniBars samples");
            expect(older.height).toBeGreaterThan(0);
            expect(newer.height).toBeGreaterThan(older.height);
            expect(newer.x).toBeGreaterThan(older.x);
        } finally {
            await browser.close();
        }
    });

    it("scales bars to the largest value, or to `max` when given", () => {
        const auto = render(<MiniBars values={[5, 10]} />);
        expect(heights(auto.container)).toEqual(["50%", "100%"]);
        const capped = render(<MiniBars values={[5, 10]} max={20} />);
        expect(heights(capped.container)).toEqual(["25%", "50%"]);
    });

    it.each([Number.NaN, Infinity, -Infinity])("uses the automatic scale when max is %s", (max) => {
        const auto = render(<MiniBars values={[1, 2, 3]} />);
        const explicit = render(<MiniBars values={[1, 2, 3]} max={max} />);
        expect(heights(explicit.container)).toEqual(heights(auto.container));
        expect(heights(explicit.container)[2]).toBe("100%");
    });

    it("clamps to the box and keeps a hairline for a tiny value, none for zero", () => {
        const { container } = render(<MiniBars values={[0, 0.1, 99]} max={10} />);
        expect(heights(container)).toEqual(["0%", "4%", "100%"]);
    });

    it("treats negative and non-finite values as zero", () => {
        const { container } = render(<MiniBars values={[-3, Number.NaN, 4]} />);
        expect(heights(container)).toEqual(["0%", "0%", "100%"]);
    });

    const sparseValues = [2];
    sparseValues[2] = 7;
    it.each([
        { sample: "a missing entry", values: sparseValues },
        { sample: "NaN", values: [2, Number.NaN, 7] },
    ])("preserves slot and label order with $sample", ({ values }) => {
        const labels = ["10:00: 2", "11:00: no samples", "12:00: 7"];
        const { container, getAllByRole } = render(<MiniBars values={values} labels={labels} />);
        const barHeights = heights(container);
        expect(barHeights).toHaveLength(3);
        expect(barHeights[1]).toBe("0%");
        expect(getAllByRole("img").map((bar) => bar.getAttribute("aria-label"))).toEqual(labels);
    });

    it("fills from a chart colour by default and from a status when asked", () => {
        const slot = render(<MiniBars values={[1]} />);
        expect(slot.container.querySelector(".bg-chart-1")).not.toBeNull();
        const status = render(<MiniBars values={[1]} series="danger" />);
        expect(status.container.querySelector(".bg-danger")).not.toBeNull();
        for (const name of CHART_SLOTS) {
            const view = render(<MiniBars values={[1]} series={name} />);
            expect(view.container.querySelector(`.bg-${name}`)).not.toBeNull();
        }
    });

    it("names each bar when labels are given and is hidden from assistive tech otherwise", () => {
        const named = render(<MiniBars values={[1, 2]} labels={["10:00: 1", "11:00: 2"]} />);
        expect(named.getAllByRole("img").map((item) => item.getAttribute("aria-label"))).toEqual([
            "10:00: 1",
            "11:00: 2",
        ]);
        const plain = render(<MiniBars values={[1, 2]} />);
        expect(plain.container.querySelector('[data-ds-chart="mini-bars"]')).toHaveAttribute(
            "aria-hidden",
            "true",
        );
    });
});
