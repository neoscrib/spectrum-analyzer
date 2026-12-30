// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";
import {openNotes, savedNote} from "../test/notebook";

it("searches across folders without flattening the root note list", async () => {
  await savedNote("Distant", "field report", "Passes/NOAA");
  const ui = await openNotes();
  expect(ui.queryByText("Distant")).toBeNull();
  fireEvent.change(ui.getByLabelText("Search notes"), {
    target: {value: "Distant"}
  });
  expect(ui.getByText("Distant")).toBeTruthy();
});
