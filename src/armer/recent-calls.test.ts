import { expect, it } from "vitest";
import type { ActiveCall, P25Event } from "./model";
import { recentCallRows, updateCallHistory } from "./recent-calls";

function grant(time: number, changes: Partial<P25Event> = {}): P25Event {
  return {
    time,
    kind: "grant",
    talkgroup: 36530,
    frequency: 852750000,
    source: 0,
    encrypted: false,
    callId: 1,
    channel: 279,
    message: "",
    nac: 0,
    system: 0,
    wacn: 0,
    rfss: 0,
    site: 0,
    members: [],
    corrections: 0,
    ...changes,
  };
}

it("keeps the latest adjacent repeat across batches and preserves intervening voice rows", () => {
  const voice = { kind: "voice", source: 701607 };
  const first = updateCallHistory(
    [],
    [
      grant(4508.4),
      grant(4508.4),
      grant(4508.5, voice),
      grant(4508.7),
      grant(4508.7),
      grant(4508.9),
    ],
  );
  const latest = grant(4509.6, { message: "Latest details" });
  const next = updateCallHistory(first, [
    grant(4509.1),
    grant(4509.4),
    grant(4509.6),
    latest,
  ]);
  expect(recentCallRows(next, [])).toEqual([
    latest,
    grant(4508.5, voice),
    grant(4508.4),
  ]);
  expect(first[0].time).toBe(4508.9);
});

it("compares only displayed columns, after resolving each assignment's status", () => {
  const latest = grant(2, { callId: 2, encrypted: null, frequency: 852750001 });
  const history = updateCallHistory([], [grant(1), latest]);
  const calls = [{ callId: 2, encrypted: false }] as ActiveCall[];
  expect(recentCallRows(history, calls)).toEqual([
    { ...latest, encrypted: false },
  ]);
  expect(recentCallRows(history, [])).toEqual([latest, grant(1)]);
});

it.each([
  { talkgroup: 36531 },
  { frequency: 853075000 },
  { source: 701607 },
  { kind: "voice" },
  { encrypted: true },
  { encrypted: null, callId: 2 },
])("keeps a row when a displayed value changes %o", (change) => {
  const next = grant(1, change);
  expect(recentCallRows(updateCallHistory([], [grant(1), next]), [])).toEqual([
    next,
    grant(1),
  ]);
});

it("applies the history limit after collapsing a long run of voice frames", () => {
  const older = Array.from({ length: 60 }, (_, i) =>
    grant(i, { source: i + 1 }),
  );
  const frames = Array.from({ length: 100 }, (_, i) =>
    grant(60 + i, { kind: "voice", source: 701607 }),
  );
  const history = updateCallHistory([], [...older, ...frames]);
  expect(history).toHaveLength(60);
  expect(history[0]).toBe(frames.at(-1));
  expect(history[1]).toBe(older.at(-1));
  expect(history.at(-1)).toBe(older[1]);
});

it("spends one history slot on matching grants across assignments and batches", () => {
  const older = Array.from({ length: 59 }, (_, i) =>
    grant(i, { source: i + 1 }),
  );
  const repeats = Array.from({ length: 100 }, (_, i) =>
    grant(60 + i, { callId: 100 + i, message: `Grant ${i}` }),
  );
  const first = updateCallHistory([], [...older, ...repeats.slice(0, 50)]);
  const history = updateCallHistory(first, repeats.slice(50));
  expect(history).toEqual([repeats.at(-1), ...older.reverse()]);
});

it("resolves pending grants before counting rows, including active-call updates without new events", () => {
  const older = Array.from({ length: 59 }, (_, i) =>
    grant(i, { source: i + 1 }),
  );
  const latest = grant(61, { encrypted: null, callId: 2 });
  const calls = [{ callId: 2, encrypted: false }] as ActiveCall[];
  const history = updateCallHistory([], [...older, grant(60), latest], calls);
  expect(history).toEqual([
    { ...latest, encrypted: false },
    ...older.reverse(),
  ]);

  const pending = updateCallHistory([], [grant(60), latest]);
  expect(pending).toHaveLength(2);
  expect(updateCallHistory(pending, [], calls)).toEqual([
    { ...latest, encrypted: false },
  ]);
});
