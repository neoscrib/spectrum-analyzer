// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";
import {openNotes} from "../test/notebook";

it("renders the draft as Markdown and restores editable source", async () => {
  const ui = await openNotes();
  fireEvent.click(ui.getByRole("button", {name: "New note"}));
  fireEvent.change(ui.getByLabelText("Note Markdown"), {
    target: {value: "**Beacon**"}
  });
  fireEvent.click(ui.getByText("Preview"));
  expect(ui.getByText("Beacon").tagName).toBe("STRONG");
  fireEvent.click(ui.getByText("Write"));
  expect(ui.getByDisplayValue("**Beacon**")).toBeTruthy();
});
