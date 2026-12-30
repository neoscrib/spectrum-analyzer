// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";
import {openNotes, savedNote} from "../test/notebook";

it("blocks backup import while editing to avoid replacing an unsaved draft", async () => {
  await savedNote("NOAA", "forecast");
  const ui = await openNotes();
  const button = ui.getByLabelText("Import notes");
  expect(button.hasAttribute("disabled")).toBe(false);
  fireEvent.click(ui.getByRole("button", {name: "New note"}));
  expect(button.hasAttribute("disabled")).toBe(true);
});
