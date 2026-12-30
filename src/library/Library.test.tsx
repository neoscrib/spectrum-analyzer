// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";
import {asset, openLibrary} from "../test/notebook";

it("reports a missing linked file and returns to available assets", async () => {
  const ui = await openLibrary("gone");
  expect(ui.getByRole("alert").textContent).toContain("missing");
  fireEvent.click(ui.getByText("Show all files"));
  expect(ui.getByText(asset.name)).toBeTruthy();
});
