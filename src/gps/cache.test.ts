import { afterEach, expect, it, vi } from "vitest";
import { liveInput } from "../meteor/model";
import { liveGpsCache, persistGpsCache } from "./cache";
import type { GpsSignal } from "./model";

const bits = ["0".repeat(300), "1".repeat(300), "10".repeat(150)];
const hex = ["0".repeat(75), "F".repeat(75), "A".repeat(75)];
const legacy = "spectrum-gps-ephemeris-v1";
const load = (signal: GpsSignal = "l1") =>
  JSON.parse(liveGpsCache(liveInput, true, signal)!.current);
const save = (
  signal: GpsSignal,
  cacheUpdates: Record<string, string[] | null>,
) => persistGpsCache({ signal, source: "live", cacheUpdates });
function storage() {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
  return entries;
}
afterEach(() => vi.unstubAllGlobals());

it("migrates legacy LNAV on live L1 startup, preserving zeroes and nibble order", () => {
  const entries = storage();
  entries.set(
    legacy,
    JSON.stringify({
      7: bits,
      12: [...bits.slice(0, 2), "01".repeat(150)],
      14: ["bad"],
      42: bits,
    }),
  );
  const expected = { 7: hex, 12: [...hex.slice(0, 2), "5".repeat(75)] };
  const l2 = liveGpsCache(liveInput, true, "l2c")!;
  expect(JSON.parse(l2.current)).toEqual({});
  expect(JSON.parse(l2.other!)).toEqual(expected);
  expect(entries.has(legacy)).toBe(true);
  expect(entries.size).toBe(1);
  expect(load()).toEqual(expected);
  expect(entries.has(legacy)).toBe(false);
  expect(JSON.parse(entries.get("spectrum-gps-ephemeris-l1-v2")!)).toEqual(
    expected,
  );
  expect(load()).toEqual(expected);
});
it("can use legacy data without deleting it when a migration write fails", () => {
  const entries = storage();
  entries.set(legacy, JSON.stringify({ 7: bits }));
  vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw Error("full");
  });
  expect(load()).toEqual({ 7: hex });
  expect(entries.has(legacy)).toBe(true);
});

it("isolates both signals, optional CNAV clocks, replacements and revocations", () => {
  const entries = storage();
  const cnav = [...hex, "B".repeat(75)];
  save("l1", { 7: hex, 9: hex });
  save("l2c", { 7: cnav, 63: hex });
  expect(load()).toEqual({ 7: hex, 9: hex });
  expect(load("l2c")).toEqual({ 7: cnav, 63: hex });
  expect(JSON.parse(liveGpsCache(liveInput, true, "l1")!.other!)).toEqual({
    7: cnav,
    63: hex,
  });
  expect(entries.size).toBe(2);
  save("l1", { 7: null, 12: hex });
  save("l2c", { 7: hex, 63: null });
  expect(load("l2c")).toEqual({ 7: hex });
  expect(load()).toEqual({ 9: hex, 12: hex });
  save("l1", { 9: null, 12: null });
  expect(entries.size).toBe(1);
  save("l2c", { 7: null });
  expect(entries.size).toBe(0);
});

it("still supplies the selected band if the other cache is unavailable", () => {
  storage();
  save("l2c", { 2: hex });
  const get = localStorage.getItem;
  vi.spyOn(localStorage, "getItem").mockImplementation((key) => {
    if (key === "spectrum-gps-ephemeris-l1-v2") throw Error("blocked");
    return get(key);
  });
  expect(liveGpsCache(liveInput, true, "l2c")).toEqual({
    current: JSON.stringify({ 2: hex }),
  });
});

it.each(["l1", "l2c"] as const)(
  "excludes generated receivers, tests and replay from %s history",
  (signal) => {
    const getItem = vi.fn(),
      setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem, setItem });
    expect(liveGpsCache(liveInput, false, signal)).toBeUndefined();
    expect(
      liveGpsCache(
        { ...liveInput, metadata: { receiver: { generated: true } } },
        true,
        signal,
      ),
    ).toBeUndefined();
    expect(
      liveGpsCache(
        {
          ...liveInput,
          replay: {
            startSeconds: 0,
            durationSeconds: null,
            frequencyOffsetHz: 0,
          },
        },
        true,
        signal,
      ),
    ).toBeUndefined();
    for (const source of ["replay", "test"] as const)
      persistGpsCache({ signal, source, cacheUpdates: { 1: hex } });
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  },
);
it("bounds storage and tolerates corrupt, unavailable or full storage", () => {
  const entries = storage();
  const key = "spectrum-gps-ephemeris-l1-v2";
  entries.set(key, "not JSON");
  expect(load()).toEqual({});
  entries.set(
    key,
    JSON.stringify({
      0: hex,
      1: hex,
      3: ["short"],
      8: ["x".repeat(75), ...hex.slice(1)],
      45: hex,
      9: [...hex, hex[0]],
      10: bits,
    }),
  );
  expect(load()).toEqual({ 1: hex });
  entries.set(key, " ".repeat(65537));
  expect(load()).toEqual({});
  const fail = () => {
    throw Error("storage disabled");
  };
  vi.stubGlobal("localStorage", { getItem: fail, setItem: fail });
  expect(() => save("l1", { 7: hex })).not.toThrow();
  expect(liveGpsCache(liveInput, true, "l1")).toBeUndefined();
});
