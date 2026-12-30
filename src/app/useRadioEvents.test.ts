// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("stops playback and releases busy state when reception fails", async () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {radio, audio} = model().hardware;
  const pause = vi.spyOn(audio, "pause");
  act(() => {
    model().hardware.setSource("live");
    model().hardware.setBusy(true);
    model().hardware.setPlaying(true);
  });
  await act(async () => {
    radio.onError("Receiver disconnected");
    await radio.stop();
  });
  expect(pause).toHaveBeenCalled();
  expect(model().hardware).toMatchObject({
    playing: false,
    busy: false,
    source: "idle",
    error: "Receiver disconnected"
  });
});
