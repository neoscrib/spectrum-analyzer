// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("invalidates stale bins on sample rate changes but locks the rate when live", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  model().hardware.fft.current = new Float32Array(10);
  act(() => model().sources.chooseCaptureRate(4800000));
  expect(model().hardware.fft.current).toBeNull();
  act(() => model().hardware.setSource("live"));
  act(() => model().sources.chooseCaptureRate(2400000));
  expect(model().hardware.settings.sampleRate).toBe(4800000);
});
