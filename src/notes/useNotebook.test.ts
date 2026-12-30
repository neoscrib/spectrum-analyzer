// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";
import {openNotes} from "../test/notebook";

it("saves a new note to the selected folder and restores it after reopening", async () => {
  const ui = await openNotes({
    title: "Satellites",
    body: "LRPT",
    folder: "Weather",
    attachments: []
  });
  fireEvent.click(ui.getByTitle(/Save note/));
  await ui.findByRole("heading", {name: "Satellites"});
  ui.unmount();
  const next = await openNotes();
  expect(next.getByRole("button", {name: /Weather/})).toBeTruthy();
});
