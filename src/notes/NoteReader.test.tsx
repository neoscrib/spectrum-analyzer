// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent, within} from "@testing-library/react";
import {openNotes, savedNote} from "../test/notebook";

it("requires a second action to delete a saved note and permits cancellation", async () => {
  const note = await savedNote("Watchlist", "Harbor");
  const ui = await openNotes({id: note.id});
  fireEvent.click(ui.getByLabelText("Delete note"));
  const prompt = ui.getByRole("alert");
  fireEvent.click(within(prompt).getByText("Cancel"));
  expect(ui.queryByRole("alert")).toBeNull();
  expect(ui.getByRole("heading", {name: "Watchlist"})).toBeTruthy();
});
