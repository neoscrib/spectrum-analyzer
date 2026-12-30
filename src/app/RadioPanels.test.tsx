// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {fireEvent} from "@testing-library/react";

import {RadioPanels} from "./RadioPanels";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("opens and collapses the broadcast multiplex independently from RDS", () => {
  const ui = mountAnalyzer(<RadioPanels />);
  const {model} = ui;
  const toggle = ui.getByRole("button", {name: "Multiplex spectrum"});
  fireEvent.click(toggle);
  expect(model().plotState.multiplexEnabled).toBe(true);
  fireEvent.click(toggle);
  expect(model().plotState.multiplexEnabled).toBe(false);
});

it("changes RDS decoding in the station panel without retuning", () => {
  const ui = mountAnalyzer(<RadioPanels />);
  const {model} = ui;
  const tuner = vi.spyOn(model().hardware.radio, "update");
  const rds = vi.spyOn(model().hardware.radio, "setWfmRds");
  fireEvent.click(ui.getByRole("button", {name: "RDS / RBDS"}));
  fireEvent.click(ui.getByLabelText("Decode RDS/RBDS"));
  expect(rds).toHaveBeenCalledWith(false);
  expect(model().hardware.settings.rds).toBe(false);
  expect(tuner).not.toHaveBeenCalled();
});
