// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("keeps temporary search tuning out of saved settings", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const saved = localStorage.getItem("spectrum-settings");
  expect(saved).toContain("wfm");
  model().hardware.temporaryTuning.current = true;
  act(() => model().hardware.setSettings({...defaults, decoder: "none"}));
  expect(localStorage.getItem("spectrum-settings")).toBe(saved);
});
