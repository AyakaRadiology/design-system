import { createRoot } from "react-dom/client";
import { Button } from "../Button.js";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "../Dialog.js";
import "../../../.storybook/base.css";

const root = document.getElementById("root");
if (!root) throw new Error("Dialog fixture needs a root element");

createRoot(root).render(
    <Dialog>
        <DialogTrigger asChild>
            <Button>Open help</Button>
        </DialogTrigger>
        <DialogContent
            title="How to label"
            actions={
                <DialogClose asChild>
                    <Button>Close help</Button>
                </DialogClose>
            }
        >
            {Array.from({ length: 30 }, (_, index) => (
                <p key={index}>Labelling rule {index + 1}</p>
            ))}
            <p>Press Enter to save the label.</p>
        </DialogContent>
    </Dialog>,
);
