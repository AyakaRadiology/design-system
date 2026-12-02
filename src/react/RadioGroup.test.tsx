// @vitest-environment jsdom
import { DirectionProvider } from "@radix-ui/react-direction";
import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { RadioGroup } from "./RadioGroup.js";

it.each([undefined, "vertical", "horizontal"] as const)(
    "ignores arrows on the other axis with orientation=%s",
    async (orientation) => {
        const user = userEvent.setup();
        const change = vi.fn();
        render(
            <RadioGroup
                orientation={orientation}
                defaultValue="a"
                onValueChange={change}
                options={["a", "b", "c"].map((value) => ({ value, label: value }))}
            />,
        );
        await user.tab();
        const first = screen.getByRole("radio", { name: "a" });
        expect(first).toHaveFocus();
        const keys =
            orientation === "horizontal" ? ["ArrowDown", "ArrowUp"] : ["ArrowRight", "ArrowLeft"];
        for (const key of keys) {
            expect(fireEvent.keyDown(first, { key })).toBe(true);
            fireEvent.keyUp(first, { key });
            await user.keyboard(`{${key}}`);
            expect(first).toHaveFocus();
            expect(first).toBeChecked();
            expect(screen.getAllByRole("radio", { checked: true })).toEqual([first]);
            expect(change).not.toHaveBeenCalled();
        }
    },
);

it.each([
    ["vertical", "ArrowRight"],
    ["vertical", "ArrowLeft"],
    ["horizontal", "ArrowDown"],
    ["horizontal", "ArrowUp"],
] as const)("tabs without selecting after holding %s group key %s", async (orientation, key) => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(
        <form>
            <RadioGroup
                orientation={orientation}
                defaultValue="a"
                options={[{ value: "a", label: "First group" }]}
            />
            <RadioGroup onValueChange={change} options={[{ value: "b", label: "Second group" }]} />
        </form>,
    );
    await user.tab();
    const first = screen.getByRole("radio", { name: "First group" });
    const second = screen.getByRole("radio", { name: "Second group" });
    expect(first).toHaveFocus();
    expect(second).not.toBeChecked();

    fireEvent.keyDown(first, { key });
    await user.tab();

    expect(second).toHaveFocus();
    expect(change).not.toHaveBeenCalled();
    expect(second).not.toBeChecked();
});

it.each(["vertical", "horizontal"] as const)(
    "preserves same-axis selection with orientation=%s",
    async (orientation) => {
        const user = userEvent.setup();
        render(
            <RadioGroup
                orientation={orientation}
                defaultValue="a"
                options={["a", "b", "c"].map((value) => ({ value, label: value }))}
            />,
        );
        await user.tab();
        await user.keyboard(orientation === "vertical" ? "{ArrowDown}" : "{ArrowRight}");
        expect(screen.getByRole("radio", { name: "b" })).toHaveFocus();
        expect(screen.getByRole("radio", { name: "b" })).toBeChecked();
        await user.keyboard(orientation === "vertical" ? "{ArrowUp}" : "{ArrowLeft}");
        expect(screen.getByRole("radio", { name: "a" })).toHaveFocus();
        expect(screen.getByRole("radio", { name: "a" })).toBeChecked();
    },
);

it.each(["altKey", "ctrlKey", "metaKey", "shiftKey"] as const)(
    "leaves ArrowLeft with %s available to the browser and ancestors",
    (modifier) => {
        const change = vi.fn();
        render(
            <RadioGroup
                orientation="horizontal"
                defaultValue="b"
                onValueChange={change}
                options={["a", "b"].map((value) => ({ value, label: value }))}
            />,
        );
        const first = screen.getByRole("radio", { name: "a" });
        const second = screen.getByRole("radio", { name: "b" });
        act(() => second.focus());
        expect(second).toHaveFocus();

        const modifiedArrow = createEvent.keyDown(second, { key: "ArrowLeft", [modifier]: true });
        const stopPropagation = vi.spyOn(modifiedArrow, "stopPropagation");
        expect.soft(fireEvent(second, modifiedArrow)).toBe(true);
        expect.soft(stopPropagation).not.toHaveBeenCalled();
        expect.soft(second).toHaveFocus();
        expect.soft(second).toBeChecked();
        expect.soft(change).not.toHaveBeenCalled();
        fireEvent.keyUp(second, { key: "ArrowLeft", [modifier]: true });

        fireEvent.keyDown(second, { key: "ArrowLeft" });
        expect(first).toHaveFocus();
        expect(first).toBeChecked();
        expect(change.mock.calls).toEqual([["a"]]);
    },
);

it("tabs into an unselected group without selecting while an outside arrow is held", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(
        <form aria-label="Settings">
            <button type="button">Previous control</button>
            <RadioGroup
                aria-label="Source"
                name="source"
                onValueChange={change}
                options={[
                    { value: "sensor", label: "Sensor" },
                    { value: "manual", label: "Manual" },
                ]}
            />
        </form>,
    );
    await user.tab();
    expect(screen.getByRole("button", { name: "Previous control" })).toHaveFocus();
    await user.keyboard("{ArrowDown>}");
    await user.tab();
    await user.keyboard("{/ArrowDown}");

    const sensor = screen.getByRole("radio", { name: "Sensor" });
    const form = screen.getByRole<HTMLFormElement>("form", { name: "Settings" });
    expect(sensor).toHaveFocus();
    expect(sensor).toHaveAttribute("tabindex", "0");
    expect.soft(change).not.toHaveBeenCalled();
    expect.soft(new FormData(form).has("source")).toBe(false);
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
});

it.each([
    ["End", "ArrowDown", "a"],
    ["Home", "ArrowUp", "d"],
    ["PageDown", "ArrowDown", "a"],
    ["PageUp", "ArrowUp", "d"],
])("applies %s then %s in order before timers run", (boundaryKey, arrowKey, expectedValue) => {
    vi.useFakeTimers();
    try {
        const change = vi.fn();
        render(
            <RadioGroup
                loop
                orientation="vertical"
                defaultValue="b"
                onValueChange={change}
                options={["a", "b", "c", "d"].map((value) => ({ value, label: value }))}
            />,
        );
        const second = screen.getByRole("radio", { name: "b" });
        second.focus();
        fireEvent.keyDown(second, { key: boundaryKey });
        expect(second).toBeChecked();
        const focused = document.activeElement;
        if (!focused) throw new Error("Expected a focused radio");
        fireEvent.keyDown(focused, { key: arrowKey });

        act(() => vi.runAllTimers());

        const expected = screen.getByRole("radio", { name: expectedValue });
        expect(expected).toBeChecked();
        expect(expected).toHaveFocus();
        expect(change.mock.calls).toEqual([[expectedValue]]);
    } finally {
        vi.useRealTimers();
    }
});

function RadioGroupWithFollowUp() {
    const [value, setValue] = useState("a");
    return (
        <form>
            <RadioGroup
                value={value}
                onValueChange={(nextValue) => {
                    setValue(nextValue);
                    if (nextValue === "b") screen.getByRole("textbox", { name: "Details" }).focus();
                }}
                options={[
                    { value: "a", label: "a" },
                    { value: "b", label: "b" },
                ]}
            />
            <input aria-label="Details" />
        </form>
    );
}

it("preserves focus moved by onValueChange during arrow selection", async () => {
    const user = userEvent.setup();
    render(<RadioGroupWithFollowUp />);
    await user.tab();
    expect(screen.getByRole("radio", { name: "a" })).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "b" })).toBeChecked();
    expect(screen.getByRole("textbox", { name: "Details" })).toHaveFocus();
});

it("uses inherited RTL direction for horizontal arrow selection and wrapping", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(
        <DirectionProvider dir="rtl">
            <RadioGroup
                aria-label="Source"
                orientation="horizontal"
                defaultValue="one"
                onValueChange={change}
                options={[
                    { value: "one", label: "One" },
                    { value: "two", label: "Two" },
                    { value: "three", label: "Three" },
                ]}
            />
        </DirectionProvider>,
    );
    await user.tab();
    expect(screen.getByRole("radio", { name: "One" })).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Three" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "Three" })).toBeChecked();
    expect(change.mock.calls).toEqual([["three"]]);

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "One" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "One" })).toBeChecked();
    expect(change.mock.calls).toEqual([["three"], ["one"]]);
});
