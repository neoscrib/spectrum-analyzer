// @vitest-environment jsdom
import {it, expect} from "vitest";
import {savedNote, asset, openLibrary} from "../test/notebook";

it("protects a file still linked to a note from deletion", async () => {
  await savedNote("Scan", "[File](attachment:" + asset.id + ")");
  const ui = await openLibrary();
  expect(
    ui.getByLabelText("Delete " + asset.name).hasAttribute("disabled")
  ).toBe(true);
});
