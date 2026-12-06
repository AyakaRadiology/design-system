// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Fragment, useState } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./Field.js";
import { Input } from "./Input.js";
import { RadioGroup } from "./RadioGroup.js";
import { Select } from "./Select.js";
import { Switch } from "./Switch.js";

function Validated() {
    const [value, setValue] = useState("");
    return (
        <Field label="Port" error={value.length > 0 && value !== "8790" ? "unknown port" : null}>
            <Input value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>
    );
}

describe("Field", () => {
    it.each([
        { nested: false, error: undefined },
        { nested: false, error: "Invalid port" },
        { nested: true, error: undefined },
        { nested: true, error: "Invalid port" },
    ])("wires a fragment control with nested=$nested and error=$error", ({ nested, error }) => {
        const consoleError = vi.spyOn(console, "error");
        const control = <Input />;
        render(
            <Field label="Port" hint="Required" error={error}>
                <>{nested ? <>{control}</> : control}</>
            </Field>,
        );
        const input = screen.getByRole("textbox");
        expect(input.id).not.toBe("");
        expect(screen.getByLabelText("Port")).toBe(input);
        expect(input).toHaveAttribute(
            "aria-describedby",
            [`${input.id}-hint`, ...(error ? [`${input.id}-error`] : [])].join(" "),
        );
        expect(input).toHaveAccessibleDescription(["Required", error].filter(Boolean).join(" "));
        if (error) expect(input).toHaveAttribute("aria-invalid", "true");
        else expect(input).not.toHaveAttribute("aria-invalid");
        expect(consoleError).not.toHaveBeenCalled();
    });

    it("resets an uncontrolled port when the fragment key changes", async () => {
        const user = userEvent.setup();
        const field = (preset: string, port: string) => (
            <Field label="Port">
                <Fragment key={preset}>
                    <input defaultValue={port} />
                </Fragment>
            </Field>
        );
        const { rerender } = render(field("A", "5432"));
        const input = screen.getByRole("textbox", { name: "Port" });
        await user.clear(input);
        await user.type(input, "5433");
        rerender(field("A", "5432"));
        expect(screen.getByRole("textbox", { name: "Port" })).toHaveValue("5433");

        rerender(field("B", "6432"));
        expect(screen.getByRole("textbox", { name: "Port" })).toHaveValue("6432");
    });

    it.each([
        <></>,
        <>
            <Input />
            <Input />
        </>,
    ])("refuses fragments without exactly one control", (child) => {
        expect(() => render(<Field label="Port">{child}</Field>)).toThrow(
            "React.Children.only expected to receive a single React element child.",
        );
    });

    it.each([
        { hint: undefined, error: undefined },
        { hint: "Digits only", error: undefined },
        { hint: undefined, error: "Invalid port" },
        { hint: "Digits only", error: "Invalid port" },
    ])("preserves existing descriptions with hint=$hint and error=$error", ({ hint, error }) => {
        render(
            <>
                <p id="format-help">Use a port number</p>
                <Field label="Port" hint={hint} error={error}>
                    <input aria-describedby="format-help" />
                </Field>
            </>,
        );
        const input = screen.getByRole("textbox", { name: "Port" });
        const expectedIds = [
            "format-help",
            ...(hint ? [`${input.id}-hint`] : []),
            ...(error ? [`${input.id}-error`] : []),
        ];
        expect(input).toHaveAttribute("aria-describedby", expectedIds.join(" "));
        expect(input).toHaveAccessibleDescription(
            ["Use a port number", hint, error].filter(Boolean).join(" "),
        );
    });

    it.each([
        { name: "empty", nodes: [] },
        { name: "empty values", nodes: [null, false, ""] },
        { name: "nested empty", nodes: [[], [null, [false, ""]]] },
        { name: "empty fragment", nodes: <></> },
        {
            name: "nested empty fragment",
            nodes: (
                <>
                    <></>
                </>
            ),
        },
        {
            name: "fragment of empty values",
            nodes: (
                <>
                    {null}
                    {false}
                    {""}
                </>
            ),
        },
        { name: "fragment with nested arrays", nodes: <>{[null, [false, ""]]}</> },
        { name: "array with empty fragment", nodes: [<Fragment key="empty" />] },
    ])("omits $name from error and hint wiring", ({ nodes }) => {
        const { container, rerender } = render(
            <Field label="Port" error={nodes}>
                <input />
            </Field>,
        );
        const input = screen.getByRole("textbox");
        expect(input).not.toHaveAttribute("aria-invalid");
        expect(input).not.toHaveAttribute("aria-describedby");
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(container.querySelector(`[id="${input.id}-error"]`)).toBeNull();

        rerender(
            <Field label="Port" hint={nodes}>
                <input />
            </Field>,
        );
        expect(input).not.toHaveAttribute("aria-describedby");
        expect(container.querySelector(`[id="${input.id}-hint"]`)).toBeNull();
    });

    it.each(["required", 0])("preserves visible nested array content: %s", (message) => {
        render(
            <Field label="Port" hint={[null, [message]]} error={[[], [false, message]]}>
                <input />
            </Field>,
        );
        expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
        expect(screen.getByRole("textbox")).toHaveAccessibleDescription(`${message} ${message}`);
        expect(screen.getByRole("alert")).toHaveTextContent(String(message));
    });

    it.each(["required", 0])("preserves visible nested fragment content: %s", (message) => {
        render(
            <Field
                label="Port"
                hint={
                    <>
                        <>{message}</>
                    </>
                }
                error={
                    <>
                        {null}
                        <>{message}</>
                    </>
                }
            >
                <input />
            </Field>,
        );
        const input = screen.getByRole("textbox");
        expect(input).toHaveAttribute("aria-invalid", "true");
        expect(input).toHaveAttribute("aria-describedby", `${input.id}-hint ${input.id}-error`);
        expect(input).toHaveAccessibleDescription(`${message} ${message}`);
        expect(screen.getByRole("alert")).toHaveTextContent(String(message));
    });

    it("points the label at the control it wraps", () => {
        render(
            <Field label="Port">
                <Input />
            </Field>,
        );
        expect(screen.getByLabelText("Port")).toBe(screen.getByRole("textbox"));
    });

    it.each([false, true])("names a RadioGroup through Field (fragment=%s)", (fragment) => {
        const group = <RadioGroup options={[{ value: "basic", label: "Basic" }]} />;
        render(
            <Field label="Plan" hint="Choose a plan">
                {fragment ? <>{group}</> : group}
            </Field>,
        );
        const control = screen.getByRole("radiogroup", { name: "Plan" });
        expect(control).toHaveAccessibleDescription("Choose a plan");
        expect(screen.getByRole("radio", { name: "Basic" })).toBeInTheDocument();
    });

    it.each(["aria-label", "aria-labelledby"] as const)("preserves an explicit %s name", (prop) => {
        render(
            <>
                <span id="plan-name">Subscription</span>
                <Field label="Plan">
                    <RadioGroup
                        options={[]}
                        {...{ [prop]: prop === "aria-label" ? "Subscription" : "plan-name" }}
                    />
                </Field>
            </>,
        );
        expect(screen.getByRole("radiogroup", { name: "Subscription" })).toBeInTheDocument();
    });

    it("uses the id the caller fixed rather than inventing one", () => {
        render(
            <Field label="Port" htmlFor="port">
                <Input />
            </Field>,
        );
        expect(screen.getByRole("textbox")).toHaveAttribute("id", "port");
    });

    it("keeps an id the control already had", () => {
        render(
            <Field label="Port">
                <Input id="preset" />
            </Field>,
        );
        expect(screen.getByRole("textbox")).toHaveAttribute("id", "preset");
    });

    it.each(["htmlFor", "id"])("wires labels and hints when %s is empty", async (idProp) => {
        const user = userEvent.setup();
        const fields = [
            { label: "Port", hint: "8790 by default" },
            { label: "Hostname", hint: "localhost by default" },
        ];
        render(
            fields.map(({ label, hint }) => (
                <Field
                    key={label}
                    label={label}
                    hint={hint}
                    htmlFor={idProp === "htmlFor" ? "" : undefined}
                >
                    <Input id={idProp === "id" ? "" : undefined} />
                </Field>
            )),
        );

        for (const { label, hint } of fields) {
            const input = screen.getByRole("textbox", { name: label });
            expect(input).toHaveAccessibleDescription(hint);
            const labelElement = screen.getByText<HTMLLabelElement>(label, { selector: "label" });
            expect(labelElement.control).toBe(input);
            await user.click(labelElement);
            expect(input).toHaveFocus();
        }
    });

    /* A hint that is not named in aria-describedby is invisible to a screen
     * reader, which is the whole reason this component wires it. */
    it("announces a hint through aria-describedby", () => {
        render(
            <Field label="Port" hint="8790 by default">
                <Input />
            </Field>,
        );
        expect(screen.getByRole("textbox")).toHaveAccessibleDescription("8790 by default");
    });

    it("announces an error and marks the control invalid", () => {
        render(
            <Field label="Port" error="must be a number">
                <Input />
            </Field>,
        );
        const input = screen.getByRole("textbox");
        expect(input).toHaveAttribute("aria-invalid", "true");
        expect(input).toHaveAccessibleDescription("must be a number");
        expect(screen.getByText("must be a number")).toHaveClass("text-danger");
    });

    it("announces a hint and an error together", () => {
        render(
            <Field label="Port" hint="8790 by default" error="must be a number">
                <Input />
            </Field>,
        );
        expect(screen.getByRole("textbox")).toHaveAccessibleDescription(
            "8790 by default must be a number",
        );
    });

    it("hydrates lists in the hint and error without replacing an edited control", () => {
        const field = (
            <Field
                label="Port"
                hint={
                    <ul aria-label="Port hints">
                        <li>Use four digits</li>
                    </ul>
                }
                error={
                    <ul aria-label="Port errors">
                        <li>Too low</li>
                        <li>Not a number</li>
                    </ul>
                }
            >
                <Input id="port" defaultValue="8790" />
            </Field>
        );
        const consoleError = vi.spyOn(console, "error");
        const consoleWarn = vi.spyOn(console, "warn");
        const onRecoverableError = vi.fn();
        const container = document.createElement("div");
        container.innerHTML = renderToString(field);
        const parsed = within(container);
        expect
            .soft(container.querySelector("#port-hint"))
            .toContainElement(parsed.getByRole("list", { name: "Port hints" }));
        expect
            .soft(parsed.getByRole("alert"))
            .toContainElement(parsed.getByRole("list", { name: "Port errors" }));

        const input = parsed.getByRole<HTMLInputElement>("textbox");
        expect(input).toHaveValue("8790");
        input.value = "8791";

        document.body.appendChild(container);
        const { getByRole } = render(field, { container, hydrate: true, onRecoverableError });

        const hydratedInput = getByRole("textbox", { name: "Port" });
        expect.soft(onRecoverableError).not.toHaveBeenCalled();
        expect.soft(consoleError).not.toHaveBeenCalled();
        expect.soft(consoleWarn).not.toHaveBeenCalled();
        expect.soft(hydratedInput).toBe(input);
        expect.soft(hydratedInput).toHaveValue("8791");
        expect(hydratedInput).toHaveAttribute("aria-describedby", "port-hint port-error");
        expect(getByRole("alert")).toHaveAttribute("id", "port-error");
    });

    it("preserves the control's invalid state when errors are shown elsewhere", () => {
        render(
            <Field label="Name">
                <input aria-invalid={true} />
            </Field>,
        );
        expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    });

    it("marks the control invalid even when it explicitly declares itself valid", () => {
        render(
            <Field label="Name" error="Required">
                <input aria-invalid={false} />
            </Field>,
        );
        expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    });

    it("marks nothing invalid when there is no error", () => {
        render(
            <Field label="Port">
                <Input />
            </Field>,
        );
        expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid");
    });

    /* `error={errors.port ?? null}` and `error={touched && message}` are how
     * every form library and every conditional spells "nothing is wrong". A
     * check against `undefined` alone read all of them as an error and put an
     * empty red paragraph under a valid field. */
    it.each([
        ["null", null],
        ["undefined", undefined],
        ["false", false],
        ["an empty string", ""],
    ])("treats %s as no error at all", (_label, error) => {
        const { container } = render(
            <Field label="Port" error={error}>
                <Input />
            </Field>,
        );
        expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid");
        expect(screen.getByRole("textbox")).not.toHaveAccessibleDescription();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(container.querySelector(".text-danger")).toBeNull();
    });

    /* A hint that renders nothing must not leave an empty description. */
    it.each([
        ["null", null],
        ["an empty string", ""],
    ])("treats %s as no hint at all", (_label, hint) => {
        const { container } = render(
            <Field label="Port" hint={hint}>
                <Input />
            </Field>,
        );
        const input = screen.getByRole("textbox");
        expect(input).not.toHaveAccessibleDescription();
        expect(container.querySelector(`[id="${input.id}-hint"]`)).toBeNull();
    });

    /* aria-describedby alone only reaches a reader that navigates back to the
     * control, which is not what happens when validation fires on blur. */
    it("announces its error", () => {
        render(
            <Field label="Port" error="must be a number">
                <Input />
            </Field>,
        );
        expect(screen.getByRole("alert")).toHaveTextContent("must be a number");
        expect(screen.getByRole("textbox")).toHaveAccessibleDescription("must be a number");
    });

    it("announces an error that appears only after the control was used", async () => {
        render(<Validated />);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        await userEvent.type(screen.getByRole("textbox"), "1");
        expect(screen.getByRole("alert")).toHaveTextContent("unknown port");
        expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    });

    /* CSS text-transform is not case-folding. `uppercase` ran "Plan θ" through
     * the same rule as the Latin letters and printed "Plan Θ" — a different
     * character from the one the other apps show for the same quantity.
     *
     * The class list is the assertion because jsdom computes no layout, so the
     * transform itself is not observable here; what IS observable, and what
     * regressed, is the class being applied at all. */
    it("does not case-transform its label", () => {
        render(
            <Field label="Plan θ">
                <Input />
            </Field>,
        );
        const label = screen.getByText("Plan θ");
        expect(label.className).not.toMatch(/\buppercase\b/);
        expect(label).toHaveClass("text-xs", "font-medium", "tracking-wide", "text-text-secondary");
        expect(label).toHaveTextContent("Plan θ");
    });

    /* Two controls under one label is not a layout this can wire correctly,
     * and labelling the first while silently orphaning the second is worse
     * than refusing. */
    it("refuses more than one control", () => {
        expect(() =>
            render(
                <Field label="Port">
                    <Input />
                    <Input />
                </Field>,
            ),
        ).toThrow();
    });

    it("labels a Select the same way it labels an Input", () => {
        render(
            <Field label="Mode">
                <Select options={[{ value: "a", label: "A" }]} placeholder="pick" />
            </Field>,
        );
        expect(screen.getByLabelText("Mode")).toBe(screen.getByRole("combobox"));
        /* A button is a labelable element, so `label[for]` does name the Radix
         * trigger. Asserted on the computed name rather than on the
         * association, because the association is only worth having if a name
         * comes out of it. */
        expect(screen.getByRole("combobox")).toHaveAccessibleName("Mode");
    });
});

describe("Input", () => {
    it("follows the accessible invalid state for its border", () => {
        render(<Input aria-invalid />);
        expect(screen.getByRole("textbox")).toHaveClass("aria-invalid:border-danger");
    });

    it("accepts typing", async () => {
        render(<Input />);
        await userEvent.type(screen.getByRole("textbox"), "8790");
        expect(screen.getByRole("textbox")).toHaveValue("8790");
    });
});

function ResettableSelect() {
    const [value, setValue] = useState<string>();
    return (
        <>
            <Select
                value={value}
                onValueChange={setValue}
                options={[
                    { value: "a", label: "Option A" },
                    { value: "b", label: "Option B" },
                ]}
                placeholder="Custom"
            />
            <button type="button" onClick={() => setValue(undefined)}>
                Clear selection
            </button>
        </>
    );
}

describe("Select", () => {
    it("shows the placeholder until something is chosen", () => {
        render(<Select options={[{ value: "v1", label: "v1" }]} placeholder="protocol" />);
        expect(screen.getByRole("combobox")).toHaveTextContent("protocol");
    });

    it("shows the chosen label and updates the form and callback when uncontrolled", async () => {
        const onValueChange = vi.fn();
        render(
            <form aria-label="Settings">
                <Select
                    name="protocol"
                    options={[
                        { value: "v1", label: "One" },
                        { value: "v2", label: "Two" },
                    ]}
                    placeholder="Choose a protocol"
                    onValueChange={onValueChange}
                />
            </form>,
        );
        const trigger = screen.getByRole("combobox");
        await userEvent.click(trigger);
        await userEvent.click(await screen.findByRole("option", { name: "Two" }));
        expect(trigger).toHaveTextContent("Two");
        expect(onValueChange).toHaveBeenCalledWith("v2");
        expect(screen.getByRole("form", { name: "Settings" })).toHaveFormValues({ protocol: "v2" });
    });

    it("restores the placeholder when the parent clears a chosen value", async () => {
        render(<ResettableSelect />);
        const trigger = screen.getByRole("combobox");
        expect(trigger).toHaveTextContent("Custom");
        await userEvent.click(trigger);
        await userEvent.click(await screen.findByRole("option", { name: "Option A" }));
        expect(trigger).toHaveTextContent("Option A");
        await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
        expect(trigger).toHaveTextContent("Custom");
    });

    /* Every assertion below is on the COMPUTED accessible name, not on the
     * attribute being present. An attribute a screen reader would ignore is
     * not a name, and the whole point of issue #11 is that the control was
     * announcing something other than what the eye reads beside it. */
    it("takes a name from aria-label when there is no visible caption", () => {
        render(<Select options={[{ value: "seq", label: "sequence" }]} aria-label="sort" />);
        expect(screen.getByRole("combobox")).toHaveAccessibleName("sort");
    });

    /* Preferred when the caption is already on screen: two sources for one
     * name drift, and the visible one is the one that gets corrected. */
    it("takes a name from a caption already on the page", () => {
        render(
            <>
                <span id="sort-caption">sort</span>
                <Select
                    options={[{ value: "seq", label: "sequence" }]}
                    aria-labelledby="sort-caption"
                />
            </>,
        );
        expect(screen.getByRole("combobox")).toHaveAccessibleName("sort");
    });

    /* The defect from issue #11, pinned so it cannot come back quietly. A
     * combobox does not take its name from its contents, so the visible
     * placeholder or value inside the trigger is NOT a name: unnamed, the
     * control announces its value and nothing about what the value is for.
     * This is why the two props above are not a nicety. */
    it("has no accessible name at all when nobody gives it one", () => {
        render(<Select options={[{ value: "seq", label: "sequence" }]} placeholder="sequence" />);
        expect(screen.getByRole("combobox")).toHaveTextContent("sequence");
        expect(screen.getByRole("combobox")).toHaveAccessibleName("");
    });

    it("accepts an id, so a caller can wire the label itself", () => {
        render(<Select options={[]} id="sort" aria-label="sort" />);
        expect(screen.getByRole("combobox")).toHaveAttribute("id", "sort");
    });

    it("wears the same height and border as an Input", () => {
        render(<Select options={[]} />);
        expect(screen.getByRole("combobox")).toHaveClass("h-8", "border-border-strong");
    });

    /* The menu floats over the page, so it names the elevated surface; the
     * trigger sits in the page and does not. */
    it("draws its menu on the elevated surface", async () => {
        render(<Select options={[{ value: "v1", label: "v1" }]} placeholder="protocol" />);
        await userEvent.click(screen.getByRole("combobox"));
        await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
        expect(screen.getByRole("listbox").closest(".bg-bg-elevated")).not.toBeNull();
    });
});

describe("Switch", () => {
    it("toggles its state and reports the change", async () => {
        const onCheckedChange = vi.fn();
        render(<Switch aria-label="Follow" onCheckedChange={onCheckedChange} />);
        const toggle = screen.getByRole("switch", { name: "Follow" });
        expect(toggle).toHaveAttribute("data-ds-control", "switch");
        expect(toggle).toHaveAttribute("data-state", "unchecked");
        await userEvent.click(toggle);
        expect(onCheckedChange).toHaveBeenCalledWith(true);
        expect(toggle).toHaveAttribute("data-state", "checked");
    });

    it("takes a name from aria-label when there is no visible caption", () => {
        render(<Switch aria-label="Follow live" />);
        expect(screen.getByRole("switch")).toHaveAccessibleName("Follow live");
    });

    it("takes a name from a caption already on the page", () => {
        render(
            <>
                <span id="follow-caption">Follow live</span>
                <Switch aria-labelledby="follow-caption" />
            </>,
        );
        expect(screen.getByRole("switch")).toHaveAccessibleName("Follow live");
    });

    it("accepts an id, so a caller can wire the label itself", () => {
        render(<Switch id="follow" aria-label="Follow" />);
        expect(screen.getByRole("switch")).toHaveAttribute("id", "follow");
    });

    it("honours a controlled checked prop", () => {
        render(<Switch aria-label="Follow" checked onCheckedChange={() => {}} />);
        expect(screen.getByRole("switch")).toHaveAttribute("data-state", "checked");
    });

    /* The travel is arithmetic: w-8 track minus p-0.5 either side minus a
     * size-3 knob leaves exactly the 16px translate-x-4 moves. */
    it("moves the knob exactly the width the track leaves it", () => {
        render(<Switch aria-label="Follow" defaultChecked />);
        const track = screen.getByRole("switch");
        expect(track).toHaveClass("h-4", "w-8", "p-0.5");
        expect(track.firstElementChild).toHaveClass("size-3", "data-[state=checked]:translate-x-4");
    });

    // jsdom has no layout: assert the state-qualified Tailwind travel rules.
    it.each(["ltr", "rtl"])("keeps checked thumb travel inside an inherited %s track", (dir) => {
        render(
            <div dir={dir}>
                <Switch aria-label="Follow" checked />
            </div>,
        );
        const track = screen.getByRole("switch");
        const thumb = track.firstElementChild;
        expect(track).not.toHaveAttribute("dir");
        expect(thumb).toHaveAttribute("data-state", "checked");
        expect(thumb).toHaveClass("data-[state=checked]:translate-x-4");
        if (dir === "rtl") {
            expect(thumb).toHaveClass("rtl:data-[state=checked]:-translate-x-4");
        }
    });

    it("is disabled when told to be", async () => {
        const onCheckedChange = vi.fn();
        render(<Switch aria-label="Follow" disabled onCheckedChange={onCheckedChange} />);
        await userEvent.click(screen.getByRole("switch"));
        expect(onCheckedChange).not.toHaveBeenCalled();
    });
});

describe("Field wires a Switch too", () => {
    it("labels it", () => {
        render(
            <Field label="Follow live">
                <Switch />
            </Field>,
        );
        expect(screen.getByLabelText("Follow live")).toBe(screen.getByRole("switch"));
        expect(screen.getByRole("switch")).toHaveAccessibleName("Follow live");
    });
});
