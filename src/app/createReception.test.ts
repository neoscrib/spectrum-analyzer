// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("recovers the audio controls if the browser rejects playback", async () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  vi.spyOn(model().hardware.audio, "start").mockRejectedValueOnce(
    Error("gesture required")
  );
  await act(async () => {
    await model().reception.toggleAudio();
  });
  expect(model().hardware).toMatchObject({
    audioBusy: false,
    playing: false,
    error: "Audio could not start: gesture required"
  });
});
