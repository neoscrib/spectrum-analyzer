// @vitest-environment jsdom
import {expect, it} from "vitest";
import {act, fireEvent} from "@testing-library/react";
import {mountAnalyzer} from "../test/AnalyzerHarness";
import {CenterTuner} from "./CenterTuner";

it("applies a draft in MHz only on submit and locks tuning during replay", () => {
  const ui = mountAnalyzer(<CenterTuner />);
  const {model} = ui;
  const center = ui.getByLabelText("CENTER FREQUENCY");
  const before = model().hardware.settings.center;
  fireEvent.change(center, {target: {value: "100.2"}});
  expect(model().hardware.settings.center).toBe(before);
  fireEvent.click(ui.getByRole("button", {name: "Tune"}));
  expect(model().hardware.settings.center).toBe(100200000);
  act(() => model().hardware.setSource("replay"));
  expect(center.hasAttribute("disabled")).toBe(true);
});
