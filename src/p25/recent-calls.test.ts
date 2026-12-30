import {required} from "../required.ts";
import {expect, it} from "vitest";
import type {ActiveCall, P25Event} from "./model";
import {updateCallHistory} from "./recent-calls";

const epoch = Date.parse("2026-12-23T21:54:05.000Z");

const grant = (time: number, changes: Partial<P25Event> = {}): P25Event => {
  return {
    time,
    kind: "grant",
    talkgroup: 24194,
    frequency: 853312500,
    source: 0,
    encrypted: false,
    callId: 1,
    channel: 369,
    message: "Grant",
    nac: 0,
    system: 0,
    wacn: 0,
    rfss: 0,
    site: 0,
    members: [],
    corrections: 0,
    ...changes
  };
};

const voice = (time: number, source: number, changes: Partial<P25Event> = {}) =>
  grant(time, {
    kind: "voice",
    channel: 0,
    source,
    message: "IMBE audio decoded",
    ...changes
  });

const active = (callId: number, source: number, encrypted: boolean | null) =>
  ({callId, source, encrypted}) as ActiveCall;

it("turns alternating DOT D3B EAST grants and voice frames into two talkers across batches", () => {
  const events = [voice(25.4, 600075)];
  for (let i = 255; i <= 310; i++) {
    events.push(i % 2 ? grant(i / 10) : voice(i / 10, 600075));
  }
  const first = updateCallHistory([], events, epoch);
  const history = updateCallHistory(
    first,
    [
      grant(32.2),
      grant(32.5, {source: 600157}),
      grant(32.8),
      voice(33, 600157),
      grant(33.1),
      voice(33.2, 600157),
      grant(33.3),
      voice(33.3, 600157),
      grant(33.5),
      voice(33.7, 600157),
      grant(35)
    ],
    epoch
  );
  expect(history).toMatchObject([
    {
      start: 32.5,
      end: 33.7,
      source: 600157,
      kind: "voice",
      message: "IMBE audio decoded"
    },
    {
      start: 25.4,
      end: 31,
      source: 600075,
      kind: "voice",
      startedUtc: "2026-12-23T21:54:30.400Z"
    }
  ]);
  expect(first).toHaveLength(1);
  expect(required(history[1]).id).toBe(required(first[0]).id);
  expect(required(history[0]).id).not.toBe(required(first[0]).id);
  expect(required(history[1]).end - required(history[1]).start).toBeCloseTo(
    5.6
  );
});

it("keeps first-observed UTC stable across midnight and measures elapsed sample time", () => {
  const midnight = Date.parse("2026-12-24T00:00:00Z");
  const first = updateCallHistory(
    [],
    [grant(0.25, {frequency: 0})],
    midnight - 1000
  );
  const history = updateCallHistory(
    first,
    [voice(1.5, 0), grant(2, {source: 31})],
    midnight
  );
  expect(history).toMatchObject([
    {
      startedUtc: "2026-12-23T23:59:59.250Z",
      start: 0.25,
      end: 1.5,
      frequency: 853312500,
      source: 31,
      kind: "voice"
    }
  ]);
  expect(first[0]).toMatchObject({kind: "grant", source: 0, end: 0.25});
});

it("updates interleaved TDMA assignments in place even on the same frequency and talkgroup", () => {
  const history = updateCallHistory(
    [],
    [
      grant(1, {encrypted: null}),
      grant(1, {callId: 2, channel: 370, encrypted: true}),
      voice(1.1, 123),
      grant(1.2, {callId: 2, channel: 370, encrypted: null}),
      voice(1.3, 0)
    ],
    epoch
  );
  expect(history).toMatchObject([
    {
      callId: 2,
      kind: "grant",
      source: 0,
      start: 1,
      end: 1.2,
      encrypted: true
    },
    {
      callId: 1,
      kind: "voice",
      source: 123,
      start: 1,
      end: 1.3,
      encrypted: false
    }
  ]);
});

it("starts a new transmission each time a known talker changes, even on voice alone", () => {
  const history = updateCallHistory(
    [],
    [voice(1, 71), voice(2, 72), voice(2.1, 0), voice(2.2, 71)],
    epoch
  );
  expect(history.map((row) => row.source)).toEqual([71, 72, 71]);
});

it("separates ended assignments and expires stale calls three seconds after the last timed observation", () => {
  const history = updateCallHistory(
    [],
    [
      grant(1),
      grant(4),
      grant(7.01),
      voice(8, 71),
      grant(10),
      grant(11.01),
      grant(11.02, {callId: 2})
    ],
    epoch
  );
  expect(history.map(({start, end}) => [start, end])).toEqual([
    [11.02, 11.02],
    [11.01, 11.01],
    [7.01, 8],
    [1, 4]
  ]);
});

it("fills missing grant evidence only on the latest talker of the exact assignment", () => {
  const history = updateCallHistory(
    [],
    [
      grant(1, {encrypted: null, source: 12}),
      grant(2, {encrypted: null, source: 13}),
      grant(3, {encrypted: true, callId: 2}),
      grant(4, {encrypted: null, callId: undefined})
    ],
    epoch
  );
  const resolved = updateCallHistory(history, [], epoch, [
    active(1, 13, false),
    active(2, 14, false)
  ]);
  expect(resolved).toMatchObject([
    {source: 0, encrypted: null},
    {source: 14, encrypted: true},
    {source: 13, encrypted: false},
    {source: 12, encrypted: null}
  ]);
  expect(required(history[2]).encrypted).toBeNull();
  expect(
    updateCallHistory(resolved, [grant(5, {kind: "control"})], epoch, [
      active(1, 13, false)
    ])
  ).toBe(resolved);
});

it("preserves known grant status, but never infers clear after voice loses confirmation", () => {
  const first = updateCallHistory(
    [],
    [grant(1), grant(2, {encrypted: null})],
    epoch
  );
  expect(required(first[0]).encrypted).toBe(false);
  const next = updateCallHistory(
    first,
    [voice(2.1, 9, {encrypted: null}), grant(2.2, {encrypted: null})],
    epoch,
    [active(1, 9, null)]
  );
  expect(next).toMatchObject([{encrypted: null, kind: "voice"}]);
});

it("retains 60 transmissions regardless of frame count and ignores unrelated events", () => {
  const older = Array.from({length: 60}, (_, i) => grant(i, {callId: i + 1}));
  const frames = Array.from({length: 100}, (_, i) =>
    voice(60 + i / 10, 701607, {callId: 61})
  );
  const first = updateCallHistory(
    [],
    [...older, ...frames.slice(0, 50)],
    epoch
  );
  const history = updateCallHistory(
    first,
    [
      ...frames.slice(50),
      grant(70, {kind: "control"}),
      grant(71, {talkgroup: 0})
    ],
    epoch
  );
  expect(history).toHaveLength(60);
  expect(history[0]).toMatchObject({start: 60, end: 69.9, source: 701607});
  expect(required(history[1]).callId).toBe(60);
  expect(history.at(-1)?.callId).toBe(2);
});
