// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";
import {asset, openLibrary} from "../test/notebook";

it("filters the library by filename and clears the empty state", async () => {
  const ui = await openLibrary();
  const search = ui.getByLabelText("Search library");
  fireEvent.change(search, {target: {value: "unknown"}});
  expect(ui.getByText("No matching files.")).toBeTruthy();
  fireEvent.change(search, {target: {value: "PASS"}});
  expect(ui.getByText(asset.name)).toBeTruthy();
});
