// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent, render} from "@testing-library/react";
import {GoesFiles} from "./GoesFiles";
import type {GoesFile} from "../goes/model";

it("hides the preview and download when a filter excludes all received files", () => {
  const file: GoesFile = {
    vc: 1,
    seconds: 1,
    product: 3,
    name: "report",
    kind: "EMWIN",
    data: new TextEncoder().encode("Fog expected")
  };
  const ui = render(<GoesFiles files={[file]} />);
  expect(ui.getByText("Fog expected")).toBeTruthy();
  const filter = ui.getByRole("searchbox", {name: "Filter GOES files"});
  fireEvent.change(filter, {target: {value: "radar"}});
  expect(ui.queryByText("Fog expected")).toBeNull();
  expect(ui.queryByRole("button", {name: "Save file"})).toBeNull();
  expect(ui.getByText("No matches.")).toBeTruthy();
  fireEvent.change(filter, {target: {value: "emwin"}});
  expect(ui.getByText("Fog expected")).toBeTruthy();
  ui.rerender(<GoesFiles files={[]} />);
  expect(ui.getByText(/Waiting for a complete product/)).toBeTruthy();
});
