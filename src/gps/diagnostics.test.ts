import {expect, it} from "vitest";
import {GpsDiagnostics, type Loss} from "./diagnostics";
import {gpsDefaults, type GpsBatch} from "./model";

const fs = 8_000_000;
const size = 65536;
const recorder = () => {
  return new GpsDiagnostics({
    source: "live",
    transport: "WebUSB",
    revision: 3,
    sampleRate: fs,
    center: 1575420000,
    format: "cu8",
    gain: null,
    ppm: 0,
    options: gpsDefaults,
    reason: "started"
  });
};
const lost = (prn: number, sample: number, confirmed = true): Loss => {
  const observation = {sample, prn, state: "lost", confirmed, dopplerHz: 25};
  return {
    firstAbnormal: {
      ...observation,
      sample: sample - 0.7 * fs,
      state: "tracking"
    },
    declaration: observation,
    reason: "bad score exceeded 700"
  };
};
const add = (
  log: GpsDiagnostics,
  n: number,
  losses: Loss[] = [],
  resetExpectedSample: number | null = null,
  batch?: GpsBatch
) => {
  log.record(
    {
      firstSample: n * size,
      startMs: 1,
      engine: "simd",
      heapBytes: 1000,
      heapGrowthBytes: 0,
      limited: false,
      captureStartMs: 0,
      dcI: 0,
      dcQ: 0.01,
      trackingMs: 1,
      acquisitionMs: 2,
      searchStartMs: 2,
      totalMs: 3,
      trace: JSON.stringify({
        losses,
        resetExpectedSample,
        observations: [],
        omitted: 0,
        promptPower: [],
        searches: []
      })
    },
    size,
    -15,
    0,
    5,
    2,
    1,
    undefined,
    batch
  );
};
it("freezes a sample-timed trigger through ring wrap with different integration boundaries and 5 s post-roll", () => {
  const log = recorder();
  for (let n = 0; n < 3500; n++) {
    add(log, n);
  }
  const at = 3500 * size + 10;
  add(log, 3500, [lost(2, at)]);
  for (let n = 3501; n < 3530; n++) {
    add(log, n);
  }
  add(log, 3530, [lost(7, at + 30 * size + 2), lost(6, at + 30 * size)]);
  expect(log.status.prns).toEqual([2, 6, 7]);
  expect(log.status.phase).toBe("collecting");
  for (let n = 3531; n < 8500; n++) {
    add(log, n);
  }
  expect(log.status.phase).toBe("ready");
  const report = log.report();
  expect(report.event?.preSeconds).toBeGreaterThanOrEqual(10);
  expect(report.event?.postSeconds).toBeGreaterThanOrEqual(5);
  expect(report.event?.postSeconds).toBeLessThan(5 + size / fs);
  expect(report.event?.losses[0]?.firstAbnormal.sample).toBe(at - 0.7 * fs);
  expect(report.latencyMs.capture.p99).toBe(5);
  expect(log.report(true).blocks.length).toBeLessThan(3500);
});
it("requires distinct confirmed channels and does not join across resets or trigger-window changes", () => {
  const log = recorder();
  add(log, 0, [lost(1, 1), lost(2, 3, false), lost(1, 100)]);
  add(log, 31, [lost(2, size * 31)]);
  expect(log.status.count).toBe(0);
  add(log, 34, [lost(3, size * 34)], 32 * size);
  expect(log.report().counters.sampleResets).toBe(1);
  expect(log.status.count).toBe(0);
  log.intervalMs = 50;
  add(log, 35, [lost(5, 35 * size)]);
  add(log, 42, [lost(6, 42 * size)]);
  expect(log.status.count).toBe(0);
  add(log, 43, [lost(7, 43 * size)]);
  log.stop("disconnect", 3);
  expect(log.status.phase).toBe("partial");
  expect(log.report().counters.discarded).toBe(3);
  expect(log.report().changes.at(-1)?.reason).toBe("disconnect");
});
it("corroborates time slips after the frozen window using multiple PRNs, allowing week wrap and an outlier", () => {
  const log = recorder();
  const nav = (sample: number, tow: number) =>
    ({
      channels: [1, 2, 3].map((prn) => ({
        prn,
        state: "tracking",
        bitSync: true,
        sample,
        tow: tow + (prn === 3 && tow < 100 ? 5 : 0)
      }))
    }) as GpsBatch;
  add(log, 0, [], null, nav(size, 604799));
  add(
    log,
    100,
    [1, 2, 3].map((p) => lost(p, 100 * size + p))
  );
  for (let n = 101; n < 900; n++) {
    add(log, n);
  }
  expect(log.status.phase).toBe("ready");
  add(log, 900, [], null, nav(901 * size, (900 * size) / fs - 1 + 0.061));
  expect(log.status.clockExcessMs).toBeCloseTo(61, 3);
  expect(log.report().event?.clockEvidence).toHaveLength(3);
});
