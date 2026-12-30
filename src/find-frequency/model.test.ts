import {required} from "../required.ts";
import {it, expect} from "vitest";
import {
  DC,
  EDGE,
  SEARCH_FFT,
  SearchEvidence,
  planWindows,
  validFrequency,
  assessCandidate,
  searchBinHz
} from "./model";
import {rate, resolution, ranges, dwell, signal, seed} from "./search.fixture";

it("finds an intermittent signal, ignores persistent background, and merges overlapping windows", () => {
  const e = new SearchEvidence(ranges, resolution);
  const centers = planWindows(ranges, rate, [[24e6, 1766e6]]);
  seed(e, centers);
  for (let pass = 0; pass < 3; pass++) {
    seed(e, centers, 433920000, "discovery");
  }
  const candidates = e.candidates();
  expect(candidates).toHaveLength(1);
  expect(Math.abs(required(candidates[0]).frequency - 433920000)).toBeLessThan(
    2 * resolution
  );
  expect(required(candidates[0]).activeVisits).toBeGreaterThan(1);
  expect(required(candidates[0]).riseDb).toBeGreaterThan(30);
  expect(e.baseline.get(e.key(434400000))?.hits).toBeGreaterThan(0);
});

it("detects two signals and changed activity on a frequency already active during baseline", () => {
  const e = new SearchEvidence(ranges, resolution);
  const base = signal(dwell(), 433920000, 2);
  e.add("baseline", base);
  const changed = signal(signal(dwell(), 433920000, 80), 434200000, 10);
  e.add("discovery", changed);
  const candidates = e.candidates();
  expect(candidates).toHaveLength(2);
  expect(
    candidates.some((c) => Math.abs(c.frequency - 433920000) < 2 * resolution)
  ).toBe(true);
});

it("returns no candidates without activity changes and masks center/edges", () => {
  const e = new SearchEvidence(ranges, resolution);
  const d = dwell();
  for (const off of [0, rate * 0.49, -rate * 0.49]) {
    signal(d, d.center + off, 400, 1);
  }
  e.add("baseline", dwell());
  e.add("discovery", d);
  expect(e.candidates()).toEqual([]);
  expect(validFrequency(434e6 + rate * EDGE + 1, d)).toBe(false);
  expect(validFrequency(434e6 + rate * DC - 1, d)).toBe(false);
});

it("requires trigger/idle separation and stable absolute frequency before confirming", () => {
  const e = new SearchEvidence(ranges, resolution);
  e.add("baseline", dwell());
  e.add("discovery", signal(dwell(), 433920000));
  const c = required(e.candidates()[0]);
  Object.assign(c, {
    triggerTrials: 5,
    triggerHits: 4,
    idleTrials: 5,
    idleHits: 0
  });
  assessCandidate(c, [[433920000], [433920000 + resolution]], resolution);
  expect(c.confirmed).toBe(true);
  c.idleHits = 4;
  assessCandidate(c, [[433920000], [433920000]], resolution);
  expect(c.confirmed).toBe(false);
  c.idleHits = 0;
  assessCandidate(c, [[433920000], [433940000]], resolution);
  expect(c.stableFrequency).toBe(false);
  expect(c.confirmed).toBe(false);
  assessCandidate(c, [[433920000], []], resolution);
  expect(c.stableFrequency).toBe(null);
});

it("can discover a power change within a broad signal that was already persistent at baseline", () => {
  const e = new SearchEvidence(ranges, resolution);
  const base = dwell();
  const changed = dwell();
  const range = [SEARCH_FFT / 2 + 70, SEARCH_FFT / 2 + 120] as const;
  for (const [capture, power] of [
    [base, 1e-4],
    [changed, 6e-4]
  ] as const) {
    capture.mean.fill(power, ...range);
    capture.peak.fill(power, ...range);
    capture.hits.fill(400, ...range);
  }
  e.add("baseline", base);
  e.add("discovery", changed);
  expect(e.candidates()).toHaveLength(1);
  expect(required(e.candidates()[0]).bandwidth).toBeGreaterThan(
    40 * resolution
  );
});

it("bounds wide-search statistics without losing short peaks, duplicating visits, or changing the FFT frequency axis", () => {
  const broad = [{low: 24e6, high: 1766e6}];
  const binHz = searchBinHz(broad, rate);
  expect(
    (required(broad[0]).high - required(broad[0]).low) / binHz
  ).toBeLessThanOrEqual(200000);
  expect(binHz).toBeGreaterThan(resolution);
  const e = new SearchEvidence(broad, binHz);
  e.add("baseline", dwell());
  e.add("discovery", signal(dwell(), 433920000));
  const c = e.candidates();
  expect(c).toHaveLength(1);
  expect(Math.abs(required(c[0]).frequency - 433920000)).toBeLessThan(
    2 * resolution
  );
  expect(required(c[0]).visits).toBe(1);
  expect(required(c[0]).activeVisits).toBe(1);
  e.clearDiscovery();
  expect(e.candidates()).toEqual([]);
  expect(searchBinHz(ranges, rate)).toBe(resolution);
});
