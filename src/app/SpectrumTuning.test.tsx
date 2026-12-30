// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";

import {SpectrumTuning} from "./SpectrumTuning";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("zooms the visible span without changing the hardware sample rate", () => {
  const ui = mountAnalyzer(<SpectrumTuning />);
  const {model} = ui;
  const {span, sampleRate, center} = model().hardware.settings;
  fireEvent.click(ui.getByLabelText("Zoom in"));
  expect(model().hardware.settings.span).toBeLessThan(span);
  expect(model().hardware.settings).toMatchObject({sampleRate, center});
});
