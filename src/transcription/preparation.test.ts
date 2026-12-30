import {required} from "../required.ts";
import {expect, it} from "vitest";
import type {SegmentEvent} from "./segmenter";
import {SpeechPreparation} from "./preparation";
import type {SpeechAudio} from "./types";
import {config, receiver, tone, segments} from "./transcription.fixture";

it("keeps receivers separate and flushes a retune / rate / epoch change", () => {
  const events: SegmentEvent[] = [];
  const p = new SpeechPreparation(config(), (e) => events.push(e));
  const packet = (id: string, epoch: string, rate = 24000): SpeechAudio => ({
    epoch,
    streamId: id,
    receiver: {
      ...receiver,
      id,
      frequencyHz: id === "a" ? 100000000 : 101000000
    },
    samples: tone(rate, id === "a" ? 1000 : 2000, 0.6),
    sampleRate: rate,
    channels: 1,
    startSeconds: 0,
    referenceMs: 100000,
    gate: true
  });
  p.push(packet("a", "first"), 0);
  p.push(packet("b", "first"), 10);
  p.push(packet("a", "second", 48000), 20);
  p.end("disconnect");
  const rs = segments(events);
  expect(rs).toHaveLength(3);
  expect(rs.map((r) => r.receiver.id).sort()).toEqual(["a", "a", "b"]);
  expect(new Set(rs.map((r) => r.id)).size).toBe(3);
  expect(required(rs[0]).endReason).toContain("input changed");
  const power = (audio: Float32Array, hz: number) => {
    const part = audio.subarray(1000);
    let re = 0;
    let im = 0;
    for (const [i, sample] of part.entries()) {
      re += sample * Math.cos((2 * Math.PI * hz * i) / 16000);
      im += sample * Math.sin((2 * Math.PI * hz * i) / 16000);
    }
    return re * re + im * im;
  };
  for (const r of rs) {
    const hz = r.receiver.id === "a" ? 1000 : 2000;
    expect(power(r.audio, hz)).toBeGreaterThan(
      100 * power(r.audio, hz === 1000 ? 2000 : 1000)
    );
  }
});

it("expires an ended digital voice stream using observed samples only", () => {
  const events: SegmentEvent[] = [];
  const p = new SpeechPreparation(config(), (e) => events.push(e));
  p.push(
    {
      epoch: "e",
      streamId: "call",
      receiver,
      samples: tone(8000, 500, 1),
      sampleRate: 8000,
      channels: 1,
      startSeconds: 12,
      referenceMs: 100000,
      gate: true
    },
    0
  );
  p.expire(2000);
  expect(segments(events)).toHaveLength(1);
  expect(
    Math.abs(required(segments(events)[0]).audio.length - 16000)
  ).toBeLessThanOrEqual(1);
});
