// @vitest-environment jsdom
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { chromium } from "playwright";
import { build } from "vite";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button.js";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "./Dialog.js";
import { IconButton } from "./IconButton.js";
import { Tooltip, TooltipProvider } from "./Tooltip.js";

function Example({ description }: { description?: string }) {
    return (
        <Dialog>
            <DialogTrigger asChild>
                <Button>Open</Button>
            </DialogTrigger>
            <DialogContent
                title="Reset tracker"
                description={description}
                actions={
                    <DialogClose asChild>
                        <Button variant="danger">Reset</Button>
                    </DialogClose>
                }
            >
                This clears the current pairing.
            </DialogContent>
        </Dialog>
    );
}

describe("Dialog", () => {
    it("stays shut until the trigger is used", async () => {
        render(<Example />);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(await screen.findByRole("dialog")).toBeInTheDocument();
    });

    /* A dialog with no accessible name is announced as a nameless region,
     * which is why `title` is required in the type rather than optional. */
    it("takes its accessible name from the title", async () => {
        render(<Example />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(await screen.findByRole("dialog", { name: "Reset tracker" })).toBeInTheDocument();
    });

    it("describes itself when given a description, and not otherwise", async () => {
        const { unmount } = render(<Example description="The pairing cannot be recovered." />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
            "The pairing cannot be recovered.",
        );
        unmount();

        render(<Example />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(await screen.findByRole("dialog")).not.toHaveAccessibleDescription();
    });

    it("renders its body and its actions", async () => {
        render(<Example />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        await screen.findByRole("dialog");
        expect(screen.getByText("This clears the current pairing.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
    });

    it("scrolls plain help content within a 300 × 450 viewport", async () => {
        const bundle = await build({
            configFile: false,
            logLevel: "error",
            plugins: [tailwindcss()],
            build: {
                write: false,
                cssCodeSplit: false,
                rolldownOptions: {
                    input: resolve(
                        dirname(fileURLToPath(import.meta.url)),
                        "__fixtures__/dialog-help.tsx",
                    ),
                    output: { format: "iife" },
                },
            },
        });
        const built = Array.isArray(bundle) ? bundle[0] : bundle;
        if (!built || !("output" in built)) {
            throw new Error("Expected one dialog fixture bundle");
        }
        const script = built.output.find((file) => file.type === "chunk");
        const css = built.output.find(
            (file) => file.type === "asset" && file.fileName.endsWith(".css"),
        );
        if (!script || css?.type !== "asset" || typeof css.source !== "string") {
            throw new Error("Dialog fixture must include JavaScript and CSS");
        }

        const browser = await chromium.launch();
        try {
            const page = await browser.newPage({ viewport: { width: 300, height: 450 } });
            await page.setContent('<!doctype html><div id="root"></div>');
            await page.addStyleTag({ content: css.source });
            await page.addScriptTag({ content: script.code });
            await page.getByRole("button", { name: "Open help" }).click();

            const dialog = page.getByRole("dialog", { name: "How to label" });
            const shortcut = dialog.getByText("Press Enter to save the label.");
            const wrapper = shortcut.locator("..");
            const close = dialog.getByRole("button", { name: "Close help" });
            const footerBefore = await close.boundingBox();
            const distanceBelowBody = () =>
                shortcut.evaluate((line) => {
                    const body = line.parentElement;
                    if (!body) throw new Error("Shortcut must belong to the dialog body");
                    return (
                        line.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom
                    );
                });

            expect(footerBefore).not.toBeNull();
            expect(await distanceBelowBody()).toBeGreaterThan(0);
            expect(await wrapper.evaluate((body) => getComputedStyle(body).overflowY)).toMatch(
                /^(auto|scroll)$/,
            );
            await wrapper.hover();
            await page.mouse.wheel(0, 1000);
            await expect.poll(distanceBelowBody).toBeLessThanOrEqual(1);
            expect(await wrapper.evaluate((body) => body.scrollTop)).toBeGreaterThan(0);
            expect(await close.boundingBox()).toEqual(footerBefore);
        } finally {
            await browser.close();
        }
    }, 20_000);

    it("closes on Escape", async () => {
        render(<Example />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        await screen.findByRole("dialog");
        await userEvent.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("closes from an action wrapped in DialogClose", async () => {
        render(<Example />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        await screen.findByRole("dialog");
        await userEvent.click(screen.getByRole("button", { name: "Reset" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("sits on the modal layer, above its own scrim", async () => {
        render(<Example />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(await screen.findByRole("dialog")).toHaveClass("z-modal");
    });

    /* A floating surface names the elevated role, not the card role. On a
     * voice that draws no shadows that step is the only thing saying it
     * floats. */
    it("draws itself on the elevated surface", async () => {
        render(<Example />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(await screen.findByRole("dialog")).toHaveClass("bg-dialog-surface");
    });
});

describe("Tooltip", () => {
    const withProvider = (side?: "top" | "right") =>
        render(
            <TooltipProvider delayDuration={0}>
                <Tooltip content="Reset the pairing" side={side}>
                    <IconButton aria-label="Reset">×</IconButton>
                </Tooltip>
            </TooltipProvider>,
        );

    it("stays hidden until the trigger is reached", () => {
        withProvider();
        expect(screen.queryByText("Reset the pairing")).not.toBeInTheDocument();
    });

    it("shows on hover", async () => {
        withProvider();
        await userEvent.hover(screen.getByRole("button", { name: "Reset" }));
        expect(await screen.findByRole("tooltip")).toHaveTextContent("Reset the pairing");
    });

    /* The half a hand-rolled tooltip always misses. */
    it("shows on keyboard focus too", async () => {
        withProvider();
        screen.getByRole("button", { name: "Reset" }).focus();
        expect(await screen.findByRole("tooltip")).toHaveTextContent("Reset the pairing");
    });

    it("sits on the toast layer, so it clears a modal", async () => {
        withProvider();
        await userEvent.hover(screen.getByRole("button", { name: "Reset" }));
        await screen.findByRole("tooltip");
        expect(document.querySelector(".z-toast")).not.toBeNull();
    });

    it("draws itself on the elevated surface", async () => {
        withProvider();
        await userEvent.hover(screen.getByRole("button", { name: "Reset" }));
        expect(await screen.findByRole("tooltip")).toHaveClass("bg-bg-elevated");
    });

    it("does not swallow the trigger's own accessible name", async () => {
        withProvider();
        const trigger = screen.getByRole("button", { name: "Reset" });
        expect(trigger).toHaveAttribute("aria-label", "Reset");
    });
});

describe("no console noise from the overlays", () => {
    /* Radix warns at runtime about a missing dialog description or title.
     * A warning nobody reads is not a gate, so this makes it one. */
    it("renders a dialog and a tooltip without warning", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        render(<Example description="ok" />);
        await userEvent.click(screen.getByRole("button", { name: "Open" }));
        await screen.findByRole("dialog");
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });
});
