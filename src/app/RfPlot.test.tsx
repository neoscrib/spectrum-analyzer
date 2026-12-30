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
  fireEvent.click(ui.getByLabelText("Show spectrum & waterfall"));
  expect(ui.container.querySelector("canvas")).toBeNull();
  expect(model().hardware.settings).toBe(settings);
  expect(ui.getByLabelText("CENTER FREQUENCY")).toBeTruthy();
});
