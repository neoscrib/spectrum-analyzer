// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";

import {RfPlot} from "./RfPlot";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("unmounts the spectrum canvas while preserving tuning and plot state", () => {
  const ui = mountAnalyzer(<RfPlot />);
  const {model} = ui;
  const {settings} = model().hardware;
  expect(ui.container.querySelector("canvas")).toBeTruthy();
  fireEvent.click(ui.getByRole("button", {name: "Spectrum & waterfall"}));
  expect(ui.container.querySelector("canvas")).toBeNull();
  expect(model().hardware.settings).toBe(settings);
  expect(model().plotState.spectrumVisible).toBe(true);
  expect(localStorage.getItem("spectrum-show-rf-plots")).toBe("true");
  fireEvent.click(ui.getByRole("button", {name: "Spectrum & waterfall"}));
  expect(ui.getByLabelText("DISPLAY SPAN")).toBeTruthy();
});
