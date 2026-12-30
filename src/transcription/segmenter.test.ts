import {required} from "../required.ts";
import {expect, it} from "vitest";
import {PreRoll} from "./segmenter";
import {receiver, segments, setupSegmenter} from "./transcription.fixture";

it("keeps circular pre-roll in chronological order", () => {
  const ring = new PreRoll(3);
  [1, 2, 3, 4, 5].forEach((n) => ring.push(n));
  expect([...ring.snapshot()]).toEqual([3, 4, 5]);
  expect(new PreRoll(0).snapshot()).toHaveLength(0);
});

it("preserves pre-roll, RF timestamps, post-roll and metadata", () => {
  const {s, events, push} = setupSegmenter();
  push(800, false, 0.01);
  push(500, true, 0.2);
  push(800, false, 0);
  s.finish("stop");
  const r = required(segments(events)[0]);
  expect(r.audio.length).toBe(1750 * 16);
  expect(r.startedAt).toBe(100300);
  expect(r.endedAt).toBe(102050);
  expect(r.audio[0]).toBeCloseTo(0.01);
  expect(r.receiver).toEqual(receiver);
  expect(events.filter((e) => e.type === "ended")).toHaveLength(1);
});

it("coalesces chatter and short pauses, rejects brief noise", () => {
  const {s, events, push} = setupSegmenter();
  push(100, true);
  push(300, false);
  push(100, true);
  push(400, false);
  push(200, true);
  push(800, false);
  push(50, true);
  push(800, false);
  s.finish("stop");
  expect(segments(events)).toHaveLength(1);
  expect(events.filter((e) => e.type === "started")).toHaveLength(2);
  expect(
    events.filter((e) => e.type === "ended").map((e) => e.discarded)
  ).toEqual([false, true]);
});

it("splits continuous transmissions with exact overlap and one logical identity", () => {
  const {s, events, push} = setupSegmenter({maxMs: 3000, overlapMs: 1000});
  push(7600, true);
  s.finish("retuned");
  const rs = segments(events);
  expect(rs.map((r) => r.audio.length / 16)).toEqual([3000, 3000, 3000, 1600]);
  expect(new Set(rs.map((r) => r.id)).size).toBe(1);
  expect(rs.map((r) => r.chunk)).toEqual([0, 1, 2, 3]);
  expect(required(rs[1]).audioStartedAt - required(rs[0]).audioStartedAt).toBe(
    2000
  );
  expect(rs.slice(1).every((r) => r.overlapMs === 1000)).toBe(true);
});

it("flushes partial frames without recursion or duplicated samples", () => {
  const {s, events} = setupSegmenter({preRollMs: 0});
  s.push(new Float32Array(16000 + 73).fill(0.1), 0, true);
  s.finish("removed");
  expect(required(segments(events)[0]).audio.length).toBe(16073);
  expect(events.filter((e) => e.type === "ended")).toHaveLength(1);
});
