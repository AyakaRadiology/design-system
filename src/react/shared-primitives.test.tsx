// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { parse } from "postcss";
import { version } from "react";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
    BuildStamp,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    Numeric,
    type NumericProps,
    RadioGroup,
    STATUS_STATES,
    StatusPill,
    type StatusState,
    TooltipProvider,
} from "./index.js";

const scales = parse(readFileSync("tokens/scales.css", "utf8"));
function declarations(selector: string) {
    const result: Record<string, string> = {};
    scales.walkRules(selector, (rule) => {
        rule.walkDecls((decl) => {
            result[decl.prop] = `${decl.value}${decl.important ? " !important" : ""}`;
        });
    });
    return result;
}

/* The reserved width travels as a count of monospace characters on a custom
 * property; `.ds-numeric-slot` is what turns it into a width. */
function slotChars(slot: HTMLElement | null | undefined) {
    return slot?.style.getPropertyValue("--ds-numeric-chars");
}

describe("DialogBody", () => {
    it("shrinks only the body within the small viewport, preserving header and footer", () => {
        render(
            <Dialog open>
                <DialogContent title="Help" actions={<Button>Close</Button>}>
                    <DialogBody aria-label="Help content">Long help</DialogBody>
                </DialogContent>
            </Dialog>,
        );
        const dialog = screen.getByRole("dialog", { name: "Help" });
        const body = screen.getByLabelText("Help content");
        expect(dialog).toHaveClass("ds-dialog-content", "flex", "flex-col");
        expect(declarations(".ds-dialog-content")).toMatchObject({
            "--dialog-surface": "var(--bg-elevated)",
        });
        expect(dialog).toHaveClass("bg-dialog-surface");
        expect(body).toHaveClass("ds-dialog-body", "min-h-0", "overflow-y-auto");
        expect(body.parentElement).toHaveClass("flex", "min-h-0", "flex-col");
        expect(screen.getByRole("heading")).toHaveClass("shrink-0");
        expect(screen.getByRole("button").parentElement).toHaveClass("shrink-0");
        expect(body).not.toContainElement(screen.getByRole("heading"));
        expect(body).not.toContainElement(screen.getByRole("button"));
        expect(declarations(".ds-dialog-content")["max-height"]).toBe(
            "calc(100svh - var(--spacing) * 8)",
        );
        expect(declarations(".ds-dialog-body")).toMatchObject({
            "max-height": "100svh",
            "scrollbar-width": "thin",
            "scrollbar-color": "var(--text-secondary) var(--dialog-surface)",
            "scrollbar-gutter": "stable",
        });
        expect(declarations(".ds-dialog-body::after")).toMatchObject({
            position: "sticky",
            bottom: "0",
            background: "linear-gradient(transparent, var(--dialog-surface) 75%)",
            "pointer-events": "none",
        });
    });

    it("scrolls plain children that outgrow the viewport cap (#300)", () => {
        render(
            <Dialog open>
                <DialogContent title="How to label" actions={<Button>Close</Button>}>
                    <p>Final shortcut</p>
                </DialogContent>
            </Dialog>,
        );
        const wrapper = screen.getByText("Final shortcut").parentElement;
        expect(wrapper).toHaveClass("min-h-0", "overflow-y-auto", "overscroll-contain");
        expect(wrapper).not.toContainElement(screen.getByRole("button"));
    });

    it("caps a fixed-width dialog to the viewport without overriding a caller's max-w (#302)", () => {
        render(
            <Dialog open>
                <DialogContent title="Mismatched pair" className="w-80">
                    <p>States</p>
                </DialogContent>
            </Dialog>,
        );
        const dialog = screen.getByRole("dialog", { name: "Mismatched pair" });
        expect(dialog).toHaveClass("w-80");
        // The width cap lives in @layer components, so a caller's `max-w-*`
        // utility still wins; a `max-w-*` default here would beat the cap.
        expect(dialog.className).not.toMatch(/(^|\s)max-w-/);
        expect(declarations(".ds-dialog-content")["max-width"]).toBe(
            "min(32rem, calc(100vw - var(--spacing) * 8))",
        );
    });
});

describe("Numeric value contract", () => {
    it("types value and children as mutually exclusive contracts", () => {
        expectTypeOf<{ value: number; children: string }>().not.toMatchTypeOf<NumericProps>();
        expectTypeOf<{ value: null; unit: string }>().toMatchTypeOf<NumericProps>();
        expectTypeOf<{ children: string; unit: string }>().toMatchTypeOf<NumericProps>();
    });

    it.each([
        ["°", "42°"],
        ["%", "42%"],
        ["mm", "42 mm"],
    ])("uses the automatic separator for a preformatted %s unit", (unit, expected) => {
        const { container } = render(<Numeric unit={unit}>42</Numeric>);
        expect(container.textContent).toBe(expected);
    });

    it("allows a preformatted unit separator override", () => {
        const { container, rerender } = render(
            <Numeric unit="mm" unitSeparator="none">
                42
            </Numeric>,
        );
        expect(container.textContent).toBe("42mm");
        rerender(
            <Numeric unit="%" unitSeparator="space">
                42
            </Numeric>,
        );
        expect(container.textContent).toBe("42 %");
    });

    it("keeps both widths across value, zero and empty, preserving unit case", () => {
        const { container, rerender } = render(
            <Numeric value={12.34} unit="mm" precision={1} reservedChars={5} />,
        );
        const value = container.querySelector<HTMLElement>('[data-slot="value"]');
        const unit = screen.getByText("mm");
        expect(container.firstChild).toHaveClass("font-mono", "tabular-nums");
        expect(value).toHaveTextContent("12.3");
        expect(slotChars(value)).toBe("5");
        expect(value).toHaveClass("ds-numeric-slot", "shrink-0");
        expect(slotChars(unit)).toBe("2");
        expect(unit).toHaveClass(
            "ds-numeric-slot",
            "shrink-0",
            "normal-case",
            "text-text-secondary",
        );
        rerender(<Numeric value={0} unit="mm" precision={1} reservedChars={5} />);
        expect(value).toHaveTextContent("0.0");
        rerender(
            <Numeric value={null} unit="mm" precision={1} showUnitWhenEmpty reservedChars={5} />,
        );
        expect(screen.getByText("—")).toHaveClass("text-text-tertiary");
        expect(screen.getByText("—")).toHaveAttribute("aria-hidden", "true");
        expect(screen.getByText("No value")).toHaveClass("sr-only");
        expect(screen.getByText("mm")).toHaveClass("text-text-tertiary", "normal-case");
        expect(slotChars(value)).toBe("5");
        expect(slotChars(screen.getByText("mm"))).toBe("2");
    });

    /* The count is only half the contract; the other half is the rule that
     * turns it into a width, which ships in the package's own CSS and is the
     * half a consumer's build can drop. */
    it("sizes both slots from the shipped class, not from an inline width", () => {
        const { container } = render(<Numeric value={1} unit="mm" reservedChars={4} />);
        for (const slot of container.querySelectorAll<HTMLElement>("[data-slot]")) {
            expect(slot).toHaveClass("ds-numeric-slot");
            expect(slot.style.width).toBe("");
        }
        expect(declarations(".ds-numeric-slot")).toMatchObject({
            width: "calc(var(--ds-numeric-chars) * 1ch)",
        });
    });

    it("defaults to six reserved characters and zero decimals, without a phantom unit", () => {
        const { container } = render(<Numeric value={-12.4} />);
        expect(slotChars(screen.getByText("-12"))).toBe("6");
        expect(container.querySelector('[data-slot="unit"]')).toBeNull();
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
        "rejects invalid readings (%s) instead of silently treating them as missing",
        (value) => {
            expect(() => render(<Numeric value={value} />)).toThrow("finite or null");
        },
    );

    it.each([-1, 1.5, 101, Number.NaN])("rejects invalid precision %s", (precision) => {
        expect(() => render(<Numeric value={null} precision={precision} />)).toThrow("precision");
    });

    it.each([0, -1, 1.5, Number.POSITIVE_INFINITY])("rejects invalid width %s", (reservedChars) => {
        expect(() => render(<Numeric value={1} reservedChars={reservedChars} />)).toThrow(
            "reservedChars",
        );
    });

    it.each([0, -1, 1.5, Number.NaN])("rejects invalid unit width %s", (reservedUnitChars) => {
        expect(() =>
            render(<Numeric value={1} unit="ms" reservedUnitChars={reservedUnitChars} />),
        ).toThrow("reservedUnitChars");
    });

    /* A latency readout counts in ms, then s, then min. Sized from the string,
     * the unit slot is three widths, and everything to its right moves twice
     * while the machine is doing nothing unusual. */
    it("pins the unit slot so a changing unit does not move the cells beside it", () => {
        const { rerender } = render(
            <Numeric value={900} unit="ms" reservedChars={4} reservedUnitChars={3} />,
        );
        const pinned = slotChars(screen.getByText("ms"));
        rerender(<Numeric value={1} unit="min" reservedChars={4} reservedUnitChars={3} />);
        expect(slotChars(screen.getByText("min"))).toBe(pinned);
        expect(pinned).toBe("3");
    });

    it("defaults the unit slot to the unit's own length", () => {
        render(<Numeric value={1} unit="mm/s" />);
        expect(slotChars(screen.getByText("mm/s"))).toBe("4");
    });

    /* The empty readout is deliberately quiet, and both halves of that are
     * contract: needle-simulator #1020 gates the widest light run in an empty
     * CT-console hero at 40px, and needle-guide #551 was a 12px dash beside a
     * 112px unit in full value colour. The dash was never the problem. */
    it("keeps the empty readout quiet at a hero size", () => {
        const heroPx = 112;
        render(
            <div style={{ fontSize: `${heroPx / 16}rem` }}>
                <Numeric value={null} unit="mm" reservedChars={4} />
            </div>,
        );
        const glyph = screen.getByText("—");
        expect(glyph).toHaveClass("ds-numeric-empty", "text-text-tertiary");
        expect(screen.queryByText("mm")).toBeNull();
        /* The box the reading will land in does not shrink with its
         * placeholder: only the glyph is scaled. */
        expect(getComputedStyle(glyph.parentElement as Element).fontSize).toBe(`${heroPx}px`);

        /* jsdom loads no stylesheet, so the size itself is asserted where it
         * is declared, and the ratio is read back rather than restated: 0.25
         * of a 112px hero is the 28px this contract promises. */
        const scale = Number(declarations(":root")["--numeric-empty-scale"]);
        expect(scale).toBe(0.25);
        expect(scale * heroPx).toBe(28);
        expect(declarations(".ds-numeric-empty")["font-size"]).toBe(
            "max(calc(var(--numeric-empty-scale) * 1em), var(--text-xs))",
        );
    });

    it("gives the empty glyph its own box, centred on the value line box", () => {
        const { container } = render(<Numeric value={null} />);
        expect(container.querySelector('[data-slot="value"]')).toHaveClass(
            "ds-numeric-value-slot",
            "ds-numeric-empty-slot",
        );
        expect(declarations(".ds-numeric-value-slot")).toMatchObject({
            "line-height": "1",
        });
        expect(declarations(".ds-numeric-empty-slot")).toMatchObject({
            display: "inline-flex",
            "align-items": "center",
            height: "1em",
        });
        expect(declarations(".ds-numeric-empty")).toMatchObject({
            display: "inline-block",
            "line-height": "1",
            "vertical-align": "middle",
        });
    });

    it.each([
        [undefined, "text-right"],
        ["inherit", "text-right"],
        ["start", "text-left"],
        ["center", "text-center"],
    ] as const)("aligns an empty slot with emptyAlign=%s", (emptyAlign, expectedClass) => {
        const { container } = render(
            <Numeric value={null} reservedChars={5} emptyAlign={emptyAlign} />,
        );
        const value = container.querySelector('[data-slot="value"]');
        expect(value).toHaveClass("ds-numeric-empty-slot", expectedClass);
        expect(declarations(".ds-numeric-empty-slot")).toMatchObject({
            display: "inline-flex",
            "align-items": "center",
            height: "1em",
        });
    });

    it("keeps live digits right-aligned when emptyAlign is set", () => {
        render(<Numeric value={12} emptyAlign="start" />);
        expect(screen.getByText("12")).toHaveClass("text-right");
    });

    it("keeps the floor above the smallest legible step in a dense row", () => {
        /* A 14px row scaled by the ratio is 3.5px, which is why the rule is a
         * max() against the xs step rather than a bare multiplication. */
        const scale = Number(declarations(":root")["--numeric-empty-scale"]);
        expect(scale * 14).toBeLessThan(12);
        expect(declarations(".ds-numeric-empty")["font-size"]).toContain("var(--text-xs)");
    });

    it("brings the unit back, muted, only when asked", () => {
        const { container, rerender } = render(
            <Numeric value={null} unit="mm" reservedChars={4} />,
        );
        expect(container.querySelector('[data-slot="unit"]')).toBeNull();
        rerender(<Numeric value={null} unit="mm" reservedChars={4} showUnitWhenEmpty />);
        const unit = screen.getByText("mm");
        expect(unit).toHaveClass("text-text-tertiary");
        expect(slotChars(unit)).toBe("2");
        rerender(<Numeric value={12} unit="mm" reservedChars={4} />);
        expect(screen.getByText("mm")).toHaveClass("text-text-secondary");
    });

    it("can reserve a blank unit slot while the value is empty", () => {
        const { container, rerender } = render(
            <Numeric value={null} unit="mm" reservedUnitChars={3} reserveUnitSlotWhenEmpty />,
        );
        const reserved = container.querySelector<HTMLElement>('[data-slot="unit"]');
        expect(reserved).toBeEmptyDOMElement();
        expect(reserved).toHaveAttribute("aria-hidden", "true");
        expect(slotChars(reserved)).toBe("3");

        rerender(<Numeric value={null} unit="mm" reservedUnitChars={3} />);
        expect(container.querySelector('[data-slot="unit"]')).toBeNull();

        rerender(
            <Numeric
                value={null}
                unit="mm"
                reservedUnitChars={3}
                reserveUnitSlotWhenEmpty
                showUnitWhenEmpty
            />,
        );
        expect(screen.getByText("mm")).not.toHaveAttribute("aria-hidden");
    });
});

describe("StatusPill semantics", () => {
    it("keeps the typed mapping and consumer rules in agreement", () => {
        const rules = readFileSync("docs/ui-rules.md", "utf8");
        expectTypeOf<StatusState<"warning">>().toEqualTypeOf<"degraded" | "stale" | "lost">();
        expect(STATUS_STATES).toEqual({
            success: ["healthy", "live"],
            warning: ["degraded", "stale", "lost"],
            danger: ["error", "invalid", "offline"],
            info: ["connecting"],
            neutral: ["unknown", "loading"],
        });
        for (const [tone, states] of Object.entries(STATUS_STATES)) {
            expect(rules).toContain(`| ${tone} | ${states.join(", ")} |`);
        }
    });

    it("opens detail on keyboard focus and dismisses it on Escape", async () => {
        render(
            <TooltipProvider>
                <StatusPill status="warning" detail="No samples for 5 seconds" tabIndex={-1}>
                    Stale
                </StatusPill>
            </TooltipProvider>,
        );
        const trigger = screen.getByText("Stale");
        expect(trigger.tabIndex).toBe(0);
        expect(screen.queryByRole("tooltip")).toBeNull();
        await userEvent.tab();
        expect(trigger).toHaveFocus();
        expect(await screen.findByRole("tooltip")).toHaveTextContent("No samples for 5 seconds");
        expect(trigger).toHaveAccessibleDescription("No samples for 5 seconds");
        await userEvent.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    });

    it("opens detail on hover and adds no tab stop without detail", async () => {
        render(
            <TooltipProvider delayDuration={0}>
                <StatusPill status="success">Live</StatusPill>
                <StatusPill status="info" detail="Waiting for handshake">
                    Connecting
                </StatusPill>
            </TooltipProvider>,
        );
        expect(screen.getByText("Live").tabIndex).toBe(-1);
        await userEvent.hover(screen.getByText("Connecting"));
        expect(await screen.findByRole("tooltip")).toHaveTextContent("Waiting for handshake");
    });

    it("prevents animation utilities from blinking the pill or label", () => {
        render(
            <StatusPill status="danger" className="animate-pulse">
                Offline
            </StatusPill>,
        );
        expect(screen.getByText("Offline")).toHaveClass("ds-status-pill");
        expect(declarations(".ds-status-pill,\n.ds-status-pill *")).toMatchObject({
            animation: "none",
            transition: "none",
        });
    });
});

const options = [
    { value: "one", label: "One" },
    { value: "two", label: "Two", disabled: true },
    { value: "three", label: "Three" },
];

describe("RadioGroup", () => {
    it("marks every package radio as a design-system control", () => {
        render(<RadioGroup aria-label="Source" options={options} />);
        for (const radio of screen.getAllByRole("radio")) {
            expect(radio).toHaveAttribute("data-ds-control", "radio");
        }
    });

    it("tabs to the selection; arrows select, skip disabled items, and wrap", async () => {
        render(<RadioGroup aria-label="Source" options={options} defaultValue="one" />);
        expect(screen.getByRole("radiogroup", { name: "Source" })).toBeInTheDocument();
        const one = screen.getByRole("radio", { name: "One" });
        const three = screen.getByRole("radio", { name: "Three" });
        await userEvent.tab();
        expect(one).toHaveFocus();
        expect(one).toBeChecked();
        await userEvent.keyboard("{ArrowDown}");
        expect(three).toBeChecked();
        expect(three).toHaveFocus();
        expect(one).not.toBeChecked();
        await userEvent.keyboard("{ArrowDown}");
        expect(one).toBeChecked();
        expect(screen.getByRole("radio", { name: "Two" })).toBeDisabled();
    });

    it("commits ArrowDown twice and ArrowUp once synchronously under React 19", async () => {
        expect(version).toMatch(/^19\./);
        const change = vi.fn();
        render(
            <RadioGroup
                aria-label="Source"
                options={options}
                defaultValue="one"
                onValueChange={change}
            />,
        );
        await userEvent.tab();
        const documentKeydown = vi.fn();
        document.addEventListener("keydown", documentKeydown);
        try {
            fireEvent.keyDown(screen.getByRole("radio", { name: "One" }), {
                key: "ArrowDown",
            });
            expect(change).toHaveBeenNthCalledWith(1, "three");
            expect(screen.getByRole("radio", { name: "Three" })).toHaveFocus();

            fireEvent.keyDown(screen.getByRole("radio", { name: "Three" }), {
                key: "ArrowDown",
            });
            expect(change).toHaveBeenNthCalledWith(2, "one");
            expect(screen.getByRole("radio", { name: "One" })).toHaveFocus();

            fireEvent.keyDown(screen.getByRole("radio", { name: "One" }), { key: "ArrowUp" });
            expect(change).toHaveBeenNthCalledWith(3, "three");
            expect(screen.getByRole("radio", { name: "Three" })).toHaveFocus();
            expect(screen.getByRole("radio", { name: "Three" })).toBeChecked();
            expect(change).toHaveBeenCalledTimes(3);
            expect(documentKeydown).not.toHaveBeenCalled();
        } finally {
            document.removeEventListener("keydown", documentKeydown);
        }
    });

    it("commits ArrowDown after a horizontal arrow in a vertical group", async () => {
        const change = vi.fn();
        render(
            <RadioGroup
                aria-label="Source"
                options={options}
                defaultValue="one"
                onValueChange={change}
            />,
        );
        await userEvent.tab();
        fireEvent.keyDown(screen.getByRole("radio", { name: "One" }), { key: "ArrowRight" });
        expect(change).not.toHaveBeenCalled();
        expect(screen.getByRole("radio", { name: "One" })).toBeChecked();
        expect(screen.getByRole("radio", { name: "One" })).toHaveFocus();
        fireEvent.keyDown(screen.getByRole("radio", { name: "One" }), {
            key: "ArrowDown",
        });
        expect(change).toHaveBeenNthCalledWith(1, "three");
        expect(screen.getByRole("radio", { name: "Three" })).toBeChecked();
        expect(screen.getByRole("radio", { name: "Three" })).toHaveFocus();
    });

    it("Space synchronously commits a focused unchecked option and submits its value", async () => {
        const change = vi.fn();
        const { container } = render(
            <form>
                <RadioGroup
                    aria-label="Source"
                    name="source"
                    options={options}
                    onValueChange={change}
                />
            </form>,
        );
        await userEvent.tab();
        const one = screen.getByRole("radio", { name: "One" });
        expect(one).not.toBeChecked();
        fireEvent.keyDown(one, { key: " " });
        expect(change).toHaveBeenCalledWith("one");
        expect(one).toBeChecked();
        const form = container.querySelector("form");
        if (!form) throw new Error("Form missing");
        expect(new FormData(form).get("source")).toBe("one");
    });

    it("keeps Enter harmless and does not submit its form", async () => {
        const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
        render(
            <form onSubmit={submit}>
                <RadioGroup aria-label="Source" options={options} />
            </form>,
        );
        await userEvent.tab();
        const one = screen.getByRole("radio", { name: "One" });
        expect(() => fireEvent.keyDown(one, { key: "Enter" })).not.toThrow();
        fireEvent.keyUp(one, { key: "Enter" });
        expect(submit).not.toHaveBeenCalled();
        expect(one).not.toBeChecked();
    });

    it("supports horizontal RTL arrows, controlled updates, and visible label clicks", async () => {
        const change = vi.fn();
        const { rerender } = render(
            <RadioGroup
                options={options}
                value="one"
                onValueChange={change}
                orientation="horizontal"
                dir="rtl"
            />,
        );
        await userEvent.tab();
        await userEvent.keyboard("{ArrowLeft>}");
        await waitFor(() => expect(change).toHaveBeenCalledWith("three"));
        await userEvent.keyboard("{/ArrowLeft}");
        expect(screen.getByRole("radio", { name: "One" })).toBeChecked();
        rerender(<RadioGroup options={options} value="three" onValueChange={change} />);
        expect(screen.getByRole("radio", { name: "Three" })).toBeChecked();
        fireEvent.click(screen.getByText("One"));
        expect(change).toHaveBeenLastCalledWith("one");
    });

    /* A boundary arrow with no destination must remain local to that keypress;
     * a later focus event is not a selection event. */
    it("does not carry a spent arrow key into a later focus", async () => {
        const change = vi.fn();
        render(
            <>
                <RadioGroup
                    aria-label="Source"
                    options={[{ value: "one", label: "One" }]}
                    onValueChange={change}
                />
                <button type="button">Elsewhere</button>
            </>,
        );
        await userEvent.tab();
        await userEvent.keyboard("{ArrowDown}");
        await userEvent.tab();
        expect(screen.getByRole("button", { name: "Elsewhere" })).toHaveFocus();
        await userEvent.tab({ shift: true });
        expect(screen.getByRole("radio", { name: "One" })).toHaveFocus();
        expect(screen.getByRole("radio", { name: "One" })).not.toBeChecked();
        expect(change).not.toHaveBeenCalled();
    });

    it("disables the whole group", async () => {
        const change = vi.fn();
        render(<RadioGroup options={options} disabled onValueChange={change} />);
        for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
        await userEvent.click(screen.getByText("One"));
        expect(change).not.toHaveBeenCalled();
    });
});

describe("BuildStamp", () => {
    it("puts unmodified build metadata on an opaque, contrast-tested voice plate", () => {
        render(
            <BuildStamp
                name="Guide"
                describe="v0.1.2-3-gabc-dirty"
                buildTime="2026-09-07T12:34:56Z"
            />,
        );
        const stamp = screen.getByText("Guide").parentElement;
        expect(stamp).toHaveClass(
            "bg-bg-elevated",
            "text-text-secondary",
            "text-xs",
            "normal-case",
        );
        expect(stamp?.className).not.toMatch(/opacity-|bg-bg-elevated\/|absolute|fixed/);
        expect(screen.getByText("v0.1.2-3-gabc-dirty")).toBeInTheDocument();
        expect(screen.getByText("2026-09-07T12:34:56Z")).toHaveAttribute(
            "datetime",
            "2026-09-07T12:34:56Z",
        );
    });

    it("keeps a consumer's existing wording, and does not call it a datetime", () => {
        const { container } = render(
            <BuildStamp name="Guide" describe="v0.1.2" buildTime="built 2026-01-01 00:00 UTC" />,
        );
        expect(screen.getByText("built 2026-01-01 00:00 UTC")).toBeInTheDocument();
        expect(container.querySelector("time")).toBeNull();
    });

    it("applies a formatter to the display while the ISO value stays machine-readable", () => {
        const format = vi.fn((iso: string) => `built ${iso.slice(0, 10)}`);
        render(
            <BuildStamp
                name="Guide"
                describe="v0.1.2"
                buildTime="2026-09-07T12:34:56Z"
                formatBuildTime={format}
            />,
        );
        expect(format).toHaveBeenCalledWith("2026-09-07T12:34:56Z");
        expect(screen.getByText("built 2026-09-07")).toHaveAttribute(
            "datetime",
            "2026-09-07T12:34:56Z",
        );
    });

    for (const interactive of [false, true]) {
        it(`preserves preworded build time with an ISO formatter (${interactive ? "interactive" : "static"})`, () => {
            const buildTime = "built 2026-01-01 00:00 UTC";
            const format = vi.fn((iso: string) => new Date(iso).toISOString());
            const { container } = render(
                <BuildStamp
                    name="app"
                    describe="v1"
                    buildTime={buildTime}
                    formatBuildTime={format}
                    {...(interactive ? { onClick: vi.fn() } : {})}
                />,
            );
            expect(format).not.toHaveBeenCalled();
            expect(screen.getByText(buildTime).tagName).toBe("SPAN");
            expect(container.querySelector("time")).toBeNull();
            if (interactive) {
                expect(screen.getByRole("button")).toHaveAttribute(
                    "aria-label",
                    `app v1 ${buildTime}`,
                );
            }
        });

        it(`formats ISO build time (${interactive ? "interactive" : "static"})`, () => {
            const buildTime = "2026-01-01T00:00:00Z";
            const shownBuildTime = "2026-01-01T00:00:00.000Z";
            const format = vi.fn((iso: string) => new Date(iso).toISOString());
            render(
                <BuildStamp
                    name="app"
                    describe="v1"
                    buildTime={buildTime}
                    formatBuildTime={format}
                    {...(interactive ? { onClick: vi.fn() } : {})}
                />,
            );
            expect(format).toHaveBeenCalledExactlyOnceWith(buildTime);
            const time = screen.getByText(shownBuildTime);
            expect(time.tagName).toBe("TIME");
            expect(time).toHaveAttribute("datetime", buildTime);
            if (interactive) {
                expect(screen.getByRole("button")).toHaveAttribute(
                    "aria-label",
                    `app v1 ${shownBuildTime}`,
                );
            }
        });
    }

    it("renders onClick as a keyboard-activatable Button-styled control", async () => {
        const click = vi.fn();
        render(
            <BuildStamp
                name="Guide"
                describe="v0.1.2"
                buildTime="2026-09-07T12:34:56Z"
                onClick={click}
            />,
        );
        const stamp = screen.getByRole("button", { name: /Guide v0\.1\.2/ });
        expect(stamp).toHaveAttribute("type", "button");
        expect(stamp).toHaveClass("bg-bg-elevated", "hover:bg-bg-subtle");
        stamp.focus();
        await userEvent.keyboard("{Enter}");
        await userEvent.keyboard(" ");
        expect(click).toHaveBeenCalledTimes(2);
    });
});
