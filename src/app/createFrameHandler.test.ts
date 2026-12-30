// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";
import type {DecoderEvent, Frame} from "../types";
import {lockedControl} from "../test/trunk";
import {grant} from "../p25/p25.fixture";
import {mountAnalyzer} from "../test/AnalyzerHarness";
import {createFrameHandler} from "./createFrameHandler";

const frame = (...events: DecoderEvent[]): Frame => ({
  type: "processed",
  samples: 200000,
  sampleRate: 20000000,
  elapsed: 2,
  revision: 1,
  rms: -38,
  clipping: 0,
  events
});

it("delivers audio immediately and batches telemetry using the actual sample clock", () => {
  const {model} = mountAnalyzer();
  const clock = vi.spyOn(performance, "now").mockReturnValue(50);
  const push = vi
    .spyOn(model().hardware.audio, "push")
    .mockImplementation(() => {});
  const load = createFrameHandler(model());
  const audio = new Float32Array(480);
  act(() =>
    load(
      frame(
        {
          type: "audio",
          sampleRate: 48000,
          channels: 2,
          firstSample: 0,
          samples: audio
        },
        {type: "message", protocol: "p25", event: grant}
      ),
      1
    )
  );
  expect(push).toHaveBeenCalledWith(audio, undefined);
  expect(model().p25.p25Feed.events).toEqual([]);
  clock.mockReturnValue(250);
  act(() =>
    load(
      frame({type: "telemetry", protocol: "p25", status: lockedControl()}),
      2
    )
  );
  expect(model().p25.p25Feed.events).toEqual([grant]);
  expect(model().p25.p25Pending.current).toHaveLength(0);
  expect(model().signals.metrics).toMatchObject({
    samples: 400000,
    cpu: 20,
    backlog: 2
  });
});

it("bounds a burst of messages and retains the original tuned channel", () => {
  const {model} = mountAnalyzer();
  const load = createFrameHandler(model());
  vi.spyOn(performance, "now").mockReturnValue(500);
  const events = Array.from({length: 305}, (_, seq): DecoderEvent => ({
    type: "message",
    protocol: "rtl433",
    data: {seq}
  }));
  act(() => load(frame(...events), 0));
  const records = model().signals.rtlMessages;
  expect(records).toHaveLength(300);
  expect(records[0]).toMatchObject({
    frequency: model().hardware.settings.channel,
    data: {seq: 5}
  });
  expect(records.at(-1)?.data.seq).toBe(304);
});
