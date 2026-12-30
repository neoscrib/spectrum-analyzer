// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";

import {RecordingControls} from "./RecordingControls";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("offers full-band IQ replay only during spectrum-only inspection", () => {
  const ui = mountAnalyzer(<RecordingControls />);
  const {model} = ui;
  expect(ui.queryByRole("region", {name: "Spectrum IQ replay"})).toBeNull();
  act(() => model().hardware.setSettings({...defaults, decoder: "none"}));
  expect(ui.getByRole("region", {name: "Spectrum IQ replay"})).toBeTruthy();
});
