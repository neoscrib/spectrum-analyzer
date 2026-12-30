// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";
import {openNotes, savedNote} from "../test/notebook";

it("navigates from a nested note to its parent folder", async () => {
  const note = await savedNote("Signal", "sample", "Weather/Satellites");
  const ui = await openNotes({id: note.id});
  const parent = ui.getByRole("button", {name: /parent folder/i});
  fireEvent.click(parent);
  expect(ui.getByRole("button", {name: /Satellites/})).toBeTruthy();
});
