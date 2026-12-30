// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, within} from "@testing-library/react";
import "../test/dialog";
import {ConfirmationDialog} from "./ConfirmationDialog";

afterEach(cleanup);

const request = () => ({
  title: "Delete file?",
  message: "Permanently remove test.cu8 from the library.",
  action: "Delete file",
  onConfirm: vi.fn<() => void>()
});

it("labels the modal and performs the requested action once, only after approval", () => {
  const pending = request();
  const dismiss = vi.fn<() => void>();
  const ui = render(
    <ConfirmationDialog request={pending} onDismiss={dismiss} />
  );
  const modal = ui.getByRole("alertdialog", {
    name: pending.title,
    description: pending.message
  });
  expect(pending.onConfirm).not.toHaveBeenCalled();
  const action = within(modal).getByRole("button", {name: pending.action});
  fireEvent.click(action);
  fireEvent.click(action);
  expect(modal.hasAttribute("open")).toBe(false);
  expect(dismiss).toHaveBeenCalledOnce();
  expect(pending.onConfirm).toHaveBeenCalledOnce();
});

it.each(["Escape", "backdrop", "Cancel"])(
  "dismisses with %s without acting on the parent dialog",
  (via) => {
    const pending = request();
    const dismiss = vi.fn<() => void>();
    const parent = vi.fn<() => void>();
    const ui = render(
      <dialog open onCancel={parent} onClick={parent} onKeyDown={parent}>
        <ConfirmationDialog request={pending} onDismiss={dismiss} />
      </dialog>
    );
    const modal = ui.getByRole("alertdialog");
    fireEvent.keyDown(modal, {ctrlKey: true, key: "s"});
    if (via === "Escape") {
      fireEvent(modal, new Event("cancel", {cancelable: true}));
    } else if (via === "backdrop") {
      fireEvent.click(modal);
    } else {
      fireEvent.click(within(modal).getByRole("button", {name: "Cancel"}));
    }
    expect(parent).not.toHaveBeenCalled();
    expect(dismiss).toHaveBeenCalledOnce();
    expect(pending.onConfirm).not.toHaveBeenCalled();
  }
);

it("cleans up an outstanding confirmation without running it when the owner unmounts", () => {
  const pending = request();
  const ui = render(
    <ConfirmationDialog request={pending} onDismiss={() => {}} />
  );
  const modal = ui.getByRole("alertdialog");
  ui.unmount();
  expect(modal.hasAttribute("open")).toBe(false);
  expect(pending.onConfirm).not.toHaveBeenCalled();
});
