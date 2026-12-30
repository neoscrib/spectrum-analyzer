import type {SearchRange, SearchDwell} from "./model";

/** Search measurements use linear FFT power, never the smoothed display trace. */
export const SEARCH_FFT = 2048;

export const EDGE = 0.38;

export const DC = 0.015;

/** Bound retained search statistics, rather than restricting useful RF ranges. */
export const searchBinHz = (
  ranges: SearchRange[],
  sampleRate: number
): number => {
  const resolution = sampleRate / SEARCH_FFT;
  const width = ranges.reduce((sum, r) => sum + r.high - r.low, 0);
  return resolution * Math.max(1, Math.ceil(width / (resolution * 200000)));
};

export const normalizeRanges = (
  ranges: SearchRange[],
  limits: [number, number][]
): SearchRange[] => {
  if (!ranges.length) {
    throw Error("Add at least one frequency range.");
  }
  const sorted = ranges
    .map((r) => {
      if (
        !Number.isFinite(r.low) ||
        !Number.isFinite(r.high) ||
        r.high <= r.low
      ) {
        throw Error(
          "Each range needs a start frequency below its end frequency."
        );
      }
      if (!limits.some(([lo, hi]) => r.low >= lo && r.high <= hi)) {
        throw Error(
          "Keep each search range within a supported receiver tuning range."
        );
      }
      return {...r};
    })
    .sort((a, b) => a.low - b.low);
  const out: SearchRange[] = [];
  for (const r of sorted) {
    const last = out.at(-1);
    if (
      last &&
      r.low <= last.high &&
      limits.some(
        ([lo, hi]) => last.low >= lo && Math.max(last.high, r.high) <= hi
      )
    ) {
      last.high = Math.max(last.high, r.high);
    } else {
      out.push(r);
    }
  }
  return out;
};

/** Overlap leaves a second view of DC holes; also observe both ends of tiny ranges. */
export const planWindows = (
  ranges: SearchRange[],
  rate: number,
  limits: [number, number][]
): number[] => {
  const centers = new Set<number>();
  for (const r of ranges) {
    const [min, max] = limits.find(([lo, hi]) => r.low >= lo && r.high <= hi)!;
    const add = (c: number) =>
      centers.add(Math.round(Math.max(min, Math.min(max, c))));
    add(r.low - rate * 0.25);
    for (
      let c = r.low + rate * 0.21;
      c < r.high + rate * 0.38;
      c += rate * 0.32
    ) {
      add(c);
    }
    add(r.high + rate * 0.25);
  }
  return [...centers].filter((c) =>
    ranges.some(
      (r) =>
        (r.high >= c - EDGE * rate && r.low <= c - DC * rate) ||
        (r.high >= c + DC * rate && r.low <= c + EDGE * rate)
    )
  );
};

export const validFrequency = (
  hz: number,
  d: Pick<SearchDwell, "center" | "usableRate">
): boolean => {
  const offset = Math.abs(hz - d.center);
  return offset <= d.usableRate * EDGE && offset >= d.usableRate * DC;
};

export const orderWindows = (
  windows: number[],
  pass: number,
  random = Math.random
): number[] => {
  // A new random starting point and alternating direction prevent periodic triggers
  // from always falling into the same dwell in consecutive passes.
  const offset =
    (Math.floor(random() * windows.length) + pass) % windows.length;
  return windows.map(
    (_, i) =>
      windows[(offset + (pass % 2 ? -i : i) + windows.length) % windows.length]!
  );
};

/** At receiver limits use two distinct offsets on the available side. */
export const confirmationCenters = (
  frequency: number,
  rate: number,
  binHz: number,
  limits: [number, number][]
): number[] => {
  const band = limits.find(([lo, hi]) => frequency >= lo && frequency <= hi);
  if (!band) {
    return [];
  }
  const [min, max] = band;
  const centers: number[] = [];
  for (const offset of [-0.22, 0.24, 0.12, -0.12, 0.32, -0.32, 0.06, -0.06]) {
    const center = Math.round(
      Math.max(min, Math.min(max, frequency + offset * rate))
    );
    if (
      validFrequency(frequency, {center, usableRate: rate}) &&
      centers.every((c) => Math.abs(center - c) >= 4 * binHz)
    ) {
      centers.push(center);
    }
    if (centers.length === 2) {
      break;
    }
  }
  return centers;
};
