import {describe, it, expect, vi} from "vitest";
import {defaults} from "../model";
import {sourceDefaults} from "../sources/model";
import {SearchSampler} from "./sampler";
import {
  DC,
  EDGE,
  SEARCH_FFT,
  SearchEvidence,
  normalizeRanges,
  planWindows,
  validFrequency,
  orderWindows,
  assessCandidate,
  confirmationCenters,
  searchBinHz,
  type SearchDwell
} from "./model";
import {FrequencySearch, type SearchPort} from "./workflow";
const rate = 2400000;
const resolution = rate / SEARCH_FFT;
const ranges = [{low: 433e6, high: 435e6}];
function dwell(center = 434e6): SearchDwell {
  return {
    center,
    sampleRate: rate,
    usableRate: rate,
    frames: 400,
    seconds: (400 * SEARCH_FFT) / rate,
    mean: new Float32Array(SEARCH_FFT).fill(1e-7),
    peak: new Float32Array(SEARCH_FFT).fill(4e-7),
    hits: new Uint32Array(SEARCH_FFT),
    clipping: 0
  };
}
function signal(d: SearchDwell, hz: number, frames = 6, peak = 1e-3) {
  const at = Math.round(((hz - d.center) / rate) * SEARCH_FFT + SEARCH_FFT / 2);
  const from = Math.max(0, at - 1);
  const to = Math.max(0, at + 2);
  const mean = d.mean.subarray(from, to);
  mean.set(mean.map((v) => v + (peak * frames) / d.frames));
  d.peak.fill(peak, from, to);
  d.hits.fill(frames, from, to);
  return d;
}
function seed(
  e: SearchEvidence,
  centers: number[],
  hz = 433920000,
  stage: "baseline" | "discovery" = "baseline",
  extra?: number
) {
  for (const c of centers) {
    const d = dwell(c);
    signal(d, 434400000, 400);
    if (stage === "discovery") {
      signal(d, hz);
    }
    if (extra) {
      signal(d, extra);
    }
    e.add(stage, d);
  }
}
describe("search measurement and ranking", () => {
  it("covers tuning/DC holes including tiny ranges, disjoint banks, and receiver limits with overlap", () => {
    for (const range of [
      [24e6, 24.2e6],
      [1765.8e6, 1766e6],
      [433919e3, 433921e3],
      [433e6, 450e6]
    ]) {
      const r = {low: range[0], high: range[1]};
      const centers = planWindows([r], rate, [[24e6, 1766e6]]);
      for (let i = 0; i <= 200; i++) {
        const hz = r.low + ((r.high - r.low) * i) / 200;
        expect(
          centers.some((center) =>
            validFrequency(hz, {center, usableRate: rate})
          ),
          `${hz}`
        ).toBe(true);
      }
    }
    expect(() =>
      normalizeRanges([{low: 0, high: 100}], [[24e6, 1766e6]])
    ).toThrow(/supported/);
    expect(
      normalizeRanges(
        [
          {low: 30e6, high: 31e6},
          {low: 30.5e6, high: 32e6}
        ],
        [[24e6, 1766e6]]
      )
    ).toEqual([{low: 30e6, high: 32e6}]);
    expect(
      planWindows([{low: 24e6, high: 1766e6}], rate, [[24e6, 1766e6]]).length
    ).toBeGreaterThan(2000);
    expect(new Set(orderWindows([1, 2, 3, 4], 0, () => 0.2))).toHaveLength(4);
    expect(orderWindows([1, 2, 3, 4], 0, () => 0.2)).not.toEqual(
      orderWindows([1, 2, 3, 4], 1, () => 0.2)
    );
  });
  it("finds an intermittent signal, ignores persistent background, and merges overlapping windows", () => {
    const e = new SearchEvidence(ranges, resolution);
    const centers = planWindows(ranges, rate, [[24e6, 1766e6]]);
    seed(e, centers);
    for (let pass = 0; pass < 3; pass++) {
      seed(e, centers, 433920000, "discovery");
    }
    const candidates = e.candidates();
    expect(candidates).toHaveLength(1);
    expect(Math.abs(candidates[0].frequency - 433920000)).toBeLessThan(
      2 * resolution
    );
    expect(candidates[0].activeVisits).toBeGreaterThan(1);
    expect(candidates[0].riseDb).toBeGreaterThan(30);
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
    const c = e.candidates()[0];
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
  it("retains a sub-millisecond burst that display averaging could miss, and excludes retune/reaction samples", () => {
    const cmd = {
      id: 7,
      revision: 2,
      usableRate: rate,
      seconds: 0.02,
      reactionSeconds: 0.01
    };
    const s = new SearchSampler(cmd, 434e6, rate);
    const skip = Math.ceil(rate * 0.13);
    const count = skip + s.targetFrames * SEARCH_FFT;
    const iq = new Uint8Array(count * 2).fill(128);
    // Strong signal confined to discarded settling/reaction time.
    for (let n = 0; n < skip; n++) {
      iq[2 * n] = 128 + Math.round(80 * Math.cos(2 * Math.PI * 0.2 * n));
      iq[2 * n + 1] = 128 + Math.round(80 * Math.sin(2 * Math.PI * 0.2 * n));
    }
    // Only one valid short FFT contains this different signal.
    for (let n = skip + SEARCH_FFT; n < skip + 2 * SEARCH_FFT; n++) {
      iq[2 * n] = 128 + Math.round(50 * Math.cos(2 * Math.PI * 0.1 * n));
      iq[2 * n + 1] = 128 + Math.round(50 * Math.sin(2 * Math.PI * 0.1 * n));
    }
    let result: SearchDwell | undefined;
    for (let at = 0; at < iq.length; at += 8192) {
      result = s.push(iq.subarray(at, at + 8192))?.result ?? result;
    }
    expect(result).toBeDefined();
    const burst = SEARCH_FFT / 2 + Math.round(0.1 * SEARCH_FFT);
    const discard = SEARCH_FFT / 2 + Math.round(0.2 * SEARCH_FFT);
    expect(result!.peak.at(burst)!).toBeGreaterThan(
      result!.mean.at(burst)! * 10
    );
    expect(result!.hits.at(burst)!).toBe(1);
    expect(result!.peak.at(discard)!).toBeLessThan(1e-7);
    expect(result!.seconds).toBeCloseTo((s.targetFrames * SEARCH_FFT) / rate);
  });
});
function fixture(mode: "one" | "two" | "unrelated" = "one") {
  let search: FrequencySearch;
  const restore = vi.fn<() => Promise<void>>(async () => {});
  const positions: number[] = [];
  const port: SearchPort = {
    restore,
    measure: async (s, _, __, signalAbort, settled) => {
      signalAbort.throwIfAborted();
      settled();
      positions.push(s.center);
      const d = dwell(s.center);
      signal(d, 434400000, 400);
      const stage = search.state.stage;
      if (
        stage === "discovery" ||
        (stage === "confirmation" &&
          search.state.prompt === "Trigger the signal now") ||
        (mode === "unrelated" && stage === "confirmation")
      ) {
        signal(d, 433920000);
        if (mode === "two") {
          signal(d, 434150000);
        }
      }
      return d;
    }
  };
  search = new FrequencySearch(
    {
      ...defaults,
      center: 434e6,
      channel: 433920000,
      decoder: "none",
      gain: 22.9
    },
    sourceDefaults("rtl"),
    ranges,
    port,
    () => {},
    () => 0.5
  );
  return {search, port, restore, positions};
}
describe("guided workflow", () => {
  it.each(["one", "two"] as const)(
    "confirms %s repeatable signal(s) with irregular observed trials and offset retunes",
    async (mode) => {
      const {search, positions} = fixture(mode);
      await search.baseline();
      expect(search.state.stage).toBe("ready");
      await search.discover();
      expect(search.state.candidates).toHaveLength(mode === "one" ? 1 : 2);
      await search.confirm();
      expect(search.state.stage).toBe("results");
      for (const c of search.state.candidates) {
        expect(c.confirmed).toBe(true);
        expect(c.triggerHits).toBe(5);
        expect(c.idleHits).toBe(0);
        expect(c.stableFrequency).toBe(true);
      }
      expect(new Set(positions).size).toBeGreaterThan(search.windows.length);
    }
  );
  it("reports an inconclusive search when activity does not follow prompts", async () => {
    const {search} = fixture("unrelated");
    await search.baseline();
    await search.discover();
    await search.confirm();
    expect(search.state.candidates.every((c) => !c.confirmed)).toBe(true);
    expect(search.state.prompt).toMatch(/No repeatable/);
    await search.discover();
    expect(search.state.stage).toBe("shortlist");
  });
  it("restores on cancel during measurements and between stages, and ignores incomplete dwells", async () => {
    const f = fixture();
    f.port.measure = (_, __, ___, signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("aborted")), {
          once: true
        })
      );
    const running = f.search.baseline();
    await f.search.cancel();
    await running;
    expect(f.restore).toHaveBeenCalledOnce();
    expect(f.search.evidence.baseline.size).toBe(0);
    expect(f.search.state.stage).toBe("canceled");
    const next = fixture();
    await next.search.baseline();
    await next.search.cancel();
    expect(next.restore).toHaveBeenCalledOnce();
  });
  it("handles a disconnect without presenting a successful restore", async () => {
    const f = fixture();
    f.port.measure = async () => {
      throw Error("USB disconnected");
    };
    f.restore.mockRejectedValueOnce(Error("gone"));
    await f.search.baseline();
    expect(f.search.state.stage).toBe("error");
    expect(f.search.state.detail).toMatch(/Receiver unavailable/);
  });
});

it("can verify distinct tuner offsets at both receiver tuning limits", () => {
  const limits: [number, number][] = [[24e6, 1766e6]];
  for (const hz of [24e6, 24.01e6, 100e6, 1765.99e6, 1766e6]) {
    const centers = confirmationCenters(hz, rate, resolution, limits);
    expect(centers).toHaveLength(2);
    expect(Math.abs(centers[0] - centers[1])).toBeGreaterThanOrEqual(
      4 * resolution
    );
    expect(
      centers.every(
        (center) =>
          center >= 24e6 &&
          center <= 1766e6 &&
          validFrequency(hz, {center, usableRate: rate})
      )
    ).toBe(true);
  }
});
it("reports no changed activity when only persistent background is observed", async () => {
  const f = fixture();
  f.port.measure = async (s, _, __, signalAbort, settled) => {
    signalAbort.throwIfAborted();
    settled();
    return signal(dwell(s.center), 434400000, 400);
  };
  await f.search.baseline();
  await f.search.discover();
  expect(f.search.state.stage).toBe("results");
  expect(f.search.state.candidates).toEqual([]);
  expect(f.search.state.detail).toMatch(/did not find/);
});
it.each(["discovery", "confirmation"] as const)(
  "cancels during %s without counting an incomplete interval",
  async (stage) => {
    const f = fixture();
    await f.search.baseline();
    if (stage === "confirmation") {
      await f.search.discover();
    }
    f.port.measure = (_, __, ___, signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("aborted")), {
          once: true
        })
      );
    const op = stage === "discovery" ? f.search.discover() : f.search.confirm();
    await f.search.cancel();
    await op;
    expect(f.restore).toHaveBeenCalledOnce();
    expect(f.search.state.stage).toBe("canceled");
    expect(f.search.state.completed).toBe(0);
    expect(
      f.search.state.candidates.every(
        (c) => c.triggerTrials === 0 && c.idleTrials === 0
      )
    ).toBe(true);
  }
);
it("includes quick trigger responses, gives idle reaction grace, and never confirms a skipped candidate", async () => {
  const f = fixture();
  await f.search.baseline();
  await f.search.discover();
  const measure = f.port.measure;
  const reactions: {prompt: string; seconds: number; reaction: number}[] = [];
  f.port.measure = async (...args) => {
    const d = await measure(...args);
    reactions.push({
      prompt: f.search.state.prompt,
      seconds: args[2],
      reaction: args[5]
    });
    if (reactions.length === 2) {
      f.search.skipCandidate();
    }
    return d;
  };
  await f.search.confirm();
  expect(reactions[0].prompt).toBe("Trigger the signal now");
  expect(reactions[0].reaction).toBe(0);
  expect(reactions[0].seconds).toBeGreaterThanOrEqual(3);
  expect(reactions[1].reaction).toBe(1.2);
  expect(f.search.state.candidates[0].confirmed).toBe(false);
  expect(f.search.state.candidates[0].triggerTrials).toBe(1);
});

it("uses the actual higher capture rate for short FFT measurements", () => {
  const sampleRate = 20000000;
  const center = 600000000;
  const s = new SearchSampler(
    {
      id: 2,
      revision: 3,
      usableRate: sampleRate,
      seconds: 0.0002,
      reactionSeconds: 0
    },
    center,
    sampleRate
  );
  s.push(new Uint8Array(Math.ceil(0.12 * sampleRate) * 2).fill(128));
  const iq = new Uint8Array(s.targetFrames * SEARCH_FFT * 2);
  for (let n = 0; n < iq.length / 2; n++) {
    iq[n * 2] = 128 + Math.round(40 * Math.cos(2 * Math.PI * 0.3 * n));
    iq[n * 2 + 1] = 128 + Math.round(40 * Math.sin(2 * Math.PI * 0.3 * n));
  }
  const d = s.push(iq)!.result!;
  expect(d.sampleRate).toBe(sampleRate);
  expect(d.seconds).toBe((s.targetFrames * SEARCH_FFT) / sampleRate);
  const peak = d.peak.indexOf(Math.max(...d.peak));
  expect(
    Math.abs(((peak - SEARCH_FFT / 2) * sampleRate) / SEARCH_FFT - 6000000)
  ).toBeLessThan(sampleRate / SEARCH_FFT);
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
  expect(e.candidates()[0].bandwidth).toBeGreaterThan(40 * resolution);
});

it("bounds wide-search statistics without losing short peaks, duplicating visits, or changing the FFT frequency axis", () => {
  const broad = [{low: 24e6, high: 1766e6}];
  const binHz = searchBinHz(broad, rate);
  expect((broad[0].high - broad[0].low) / binHz).toBeLessThanOrEqual(200000);
  expect(binHz).toBeGreaterThan(resolution);
  const e = new SearchEvidence(broad, binHz);
  e.add("baseline", dwell());
  e.add("discovery", signal(dwell(), 433920000));
  const c = e.candidates();
  expect(c).toHaveLength(1);
  expect(Math.abs(c[0].frequency - 433920000)).toBeLessThan(2 * resolution);
  expect(c[0].visits).toBe(1);
  expect(c[0].activeVisits).toBe(1);
  e.clearDiscovery();
  expect(e.candidates()).toEqual([]);
  expect(searchBinHz(ranges, rate)).toBe(resolution);
});
