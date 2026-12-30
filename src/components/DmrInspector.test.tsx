// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {batch} from "../dmr/model.fixture";
import {DmrInspector} from "./DmrInspector";

it("updates protocol details as the packet filter changes", () => {
  const ui = render(<DmrInspector b={batch} />);
  const search = ui.getByPlaceholderText("Protocol, radio ID, state…");
  fireEvent.change(search, {target: {value: "unknown"}});
  expect(ui.getByText(/No matching packets/)).toBeTruthy();
  fireEvent.change(search, {target: {value: "lrrp"}});
  expect(ui.getByTestId("dmr-layers").textContent).toContain("LRRP");
});
