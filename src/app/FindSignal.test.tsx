// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act, fireEvent} from "@testing-library/react";

import {FindSignal} from "./FindSignal";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("prevents a generated signal from starting a live survey", () => {
  const ui = mountAnalyzer(<FindSignal />);
  const {model} = ui;
  act(() => model().hardware.setSource("test"));
  fireEvent.click(ui.getByRole("button", {name: "Find Frequency"}));
  expect(
    ui
      .getByRole("button", {name: "Measure background"})
      .hasAttribute("disabled")
  ).toBe(true);
  expect(ui.getByText(/cannot be swept/)).toBeTruthy();
});
