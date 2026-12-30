// @vitest-environment jsdom
import {it, expect, vi} from "vitest";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("stops routing speech after unmount", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {radio} = model().hardware;
  const stop = vi.spyOn(radio, "setSpeechEnabled");
  const dispose = vi.spyOn(model().speech.transcription, "dispose");
  ui.unmount();
  expect(stop).toHaveBeenCalledWith(false);
  expect(dispose).toHaveBeenCalledOnce();
});
