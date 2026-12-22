import { afterEach, expect, it, vi } from "vitest";
import { liveInput } from "../meteor/model";
import { liveGpsCache, persistGpsCache } from "./cache";

const bits: [string, string, string] = [
  "0".repeat(300),
  "1".repeat(300),
  "10".repeat(150),
];
const load = () => JSON.parse(liveGpsCache(liveInput, true)!);
afterEach(() => vi.unstubAllGlobals());

it("merges only updated satellites and honors revocation", () => {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key),
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
  persistGpsCache({ source: "live", cacheUpdates: { 7: bits, 9: bits } });
  persistGpsCache({ source: "live", cacheUpdates: { 7: null, 12: bits } });
  expect(load()).toEqual({ 9: bits, 12: bits });
  persistGpsCache({ source: "live", cacheUpdates: { 9: null, 12: null } });
  expect(entries.size).toBe(0);
});

it("isolates generated receivers, tests and recordings from live history", () => {
  const getItem = vi.fn();
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem, setItem });
  expect(liveGpsCache(liveInput, false)).toBeUndefined();
  expect(
    liveGpsCache(
      { ...liveInput, metadata: { receiver: { generated: true } } },
      true,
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
    ),
  ).toBeUndefined();
  for (const source of ["replay", "test"] as const)
    persistGpsCache({ source, cacheUpdates: { 1: bits } });
  expect(getItem).not.toHaveBeenCalled();
  expect(setItem).not.toHaveBeenCalled();
});

it("bounds storage and tolerates corrupt, unavailable or full storage", () => {
  const fail = () => {
    throw Error("storage disabled");
  };
  const getItem = vi
    .fn()
    .mockReturnValueOnce("not JSON")
    .mockReturnValueOnce(
      JSON.stringify({
        0: bits,
        1: bits,
        3: ["short"],
        8: ["x".repeat(300), ...bits.slice(1)],
        45: bits,
      }),
    )
    .mockReturnValueOnce(" ".repeat(65537))
    .mockReturnValueOnce(null)
    .mockImplementation(fail);
  vi.stubGlobal("localStorage", { getItem, setItem: fail });
  expect(load()).toEqual({});
  expect(load()).toEqual({ 1: bits });
  expect(load()).toEqual({});
  expect(() =>
    persistGpsCache({ source: "live", cacheUpdates: { 7: bits } }),
  ).not.toThrow();
  expect(liveGpsCache(liveInput, true)).toBeUndefined();
});
