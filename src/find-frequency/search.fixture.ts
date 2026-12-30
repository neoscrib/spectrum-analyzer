import {type Mock, vi} from "vitest";

import {defaults} from "../model";
import {sourceDefaults} from "../sources/model";
import {type SearchEvidence, SEARCH_FFT, type SearchDwell} from "./model";

import {FrequencySearch, type SearchPort} from "./workflow";

export const rate = 2400000;

export const resolution = rate / SEARCH_FFT;

export const ranges = [{low: 433e6, high: 435e6}];

export const dwell = (center = 434e6): SearchDwell => {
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
};

export const signal = (
  d: SearchDwell,
  hz: number,
  frames = 6,
  peak = 1e-3
): SearchDwell => {
  const at = Math.round(((hz - d.center) / rate) * SEARCH_FFT + SEARCH_FFT / 2);
  const from = Math.max(0, at - 1);
  const to = Math.max(0, at + 2);
  const mean = d.mean.subarray(from, to);
  mean.set(mean.map((v) => v + (peak * frames) / d.frames));
  d.peak.fill(peak, from, to);
  d.hits.fill(frames, from, to);
  return d;
};

export const seed = (
  e: SearchEvidence,
  centers: number[],
  hz = 433920000,
  stage: "baseline" | "discovery" = "baseline",
  extra?: number
): void => {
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
};

export const fixture = (
  mode: "one" | "two" | "unrelated" = "one"
): {
  search: FrequencySearch;
  port: SearchPort;
  restore: Mock<() => Promise<void>>;
  positions: number[];
} => {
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
};
