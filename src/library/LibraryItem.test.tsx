// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {fireEvent} from "@testing-library/react";
import {asset, openLibrary} from "../test/notebook";

it("attaches an existing asset by identity", async () => {
  const select = vi.fn<() => void>();
  const ui = await openLibrary(undefined, select);
  fireEvent.click(ui.getByRole("button", {name: "Attach"}));
  expect(select).toHaveBeenCalledWith(asset);
});
