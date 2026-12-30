/** Search measurements use linear FFT power, never the smoothed display trace. */
export const SEARCH_FFT = 2048;
export const EDGE = 0.38;
export const DC = 0.015;
/** Bound retained search statistics, rather than restricting useful RF ranges. */
export function searchBinHz(ranges: SearchRange[], sampleRate: number) {
  const resolution = sampleRate / SEARCH_FFT;
  const width = ranges.reduce((sum, r) => sum + r.high - r.low, 0);
  return resolution * Math.max(1, Math.ceil(width / (resolution * 200000)));
}
export interface SearchRange {
  low: number;
  high: number;
}
export interface SearchDwell {
  center: number;
  sampleRate: number;
  usableRate: number;
  frames: number;
  seconds: number;
  mean: Float32Array;
  peak: Float32Array;
  hits: Uint32Array;
  clipping: number;
}
export interface SearchCommand {
  id: number;
  revision: number;
  usableRate: number;
  seconds: number;
  reactionSeconds: number;
}
export interface SearchUpdate {
  id: number;
  settled: boolean;
  result?: SearchDwell;
}
export interface Candidate {
  id: number;
  frequency: number;
  low: number;
  high: number;
  bandwidth: number;
  riseDb: number;
  score: number;
  visits: number;
  activeVisits: number;
  triggerHits: number;
  triggerTrials: number;
  idleHits: number;
  idleTrials: number;
  stableFrequency: boolean | null;
  confirmed: boolean;
}
export function normalizeRanges(
  ranges: SearchRange[],
  limits: [number, number][]
) {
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
}
/** Overlap leaves a second view of DC holes; also observe both ends of tiny ranges. */
export function planWindows(
  ranges: SearchRange[],
  rate: number,
  limits: [number, number][]
) {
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
}
export function validFrequency(
  hz: number,
  d: Pick<SearchDwell, "center" | "usableRate">
) {
  const offset = Math.abs(hz - d.center);
  return offset <= d.usableRate * EDGE && offset >= d.usableRate * DC;
}
export function orderWindows(
  windows: number[],
  pass: number,
  random = Math.random
) {
  // A new random starting point and alternating direction prevent periodic triggers
  // from always falling into the same dwell in consecutive passes.
  const offset =
    (Math.floor(random() * windows.length) + pass) % windows.length;
  return windows.map(
    (_, i) =>
      windows[(offset + (pass % 2 ? -i : i) + windows.length) % windows.length]
  );
}
const db = (p: number) => 10 * Math.log10(Math.max(p, 1e-12));
/** At receiver limits use two distinct offsets on the available side. */
export function confirmationCenters(
  frequency: number,
  rate: number,
  binHz: number,
  limits: [number, number][]
) {
  const [min, max] = limits.find(
    ([lo, hi]) => frequency >= lo && frequency <= hi
  )!;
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
}
interface Cell {
  sum: number;
  frames: number;
  peak: number;
  hits: number;
  visits: number;
  activeVisits: number;
  frequency: number;
}
export class SearchEvidence {
  readonly baseline = new Map<number, Cell>();
  readonly discovery = new Map<number, Cell>();
  private noises = new Map<number, number>();
  private eligible = new Set<number>();
  clipping = 0;
  constructor(
    readonly ranges: SearchRange[],
    readonly binHz: number
  ) {}
  key(hz: number) {
    return Math.round(hz / this.binHz);
  }
  private localNoise(key: number) {
    const cached = this.noises.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const neighbors: number[] = [];
    for (let i = -12; i <= 12; i++) {
      const c = this.baseline.get(key + i);
      if (c) {
        neighbors.push(c.sum / c.frames);
      }
    }
    neighbors.sort((a, b) => a - b);
    const noise = neighbors[Math.floor(neighbors.length / 3)] ?? 1e-10;
    this.noises.set(key, noise);
    return noise;
  }
  threshold(hz: number) {
    const key = this.key(hz);
    const b = this.baseline.get(key);
    return Math.max(
      (b ? b.sum / b.frames : 1e-10) * 4,
      this.localNoise(key) * 20,
      1e-9
    );
  }
  add(stage: "baseline" | "discovery", d: SearchDwell) {
    if (stage === "baseline") {
      this.noises.clear();
    }
    this.clipping = Math.max(this.clipping, d.clipping);
    const map = stage === "baseline" ? this.baseline : this.discovery;
    const observed = new Map<
      number,
      {mean: number; peak: number; hits: number; frequency: number}
    >();
    for (let i = 0; i < d.mean.length; i++) {
      const hz =
        d.center + ((i - d.mean.length / 2) * d.sampleRate) / d.mean.length;
      if (
        !validFrequency(hz, d) ||
        !this.ranges.some((r) => hz >= r.low && hz <= r.high)
      ) {
        continue;
      }
      const key = this.key(hz);
      const previous = observed.get(key);
      // Several native FFT bins can share a wide-search cell. Preserve the
      // strongest short peak and actual frequency without diluting a burst, and
      // count the cell once per dwell rather than counting bins as new visits.
      observed.set(key, {
        mean: Math.max(previous?.mean ?? 0, d.mean.at(i)!),
        peak: Math.max(previous?.peak ?? 0, d.peak.at(i)!),
        hits: Math.max(previous?.hits ?? 0, d.hits.at(i)!),
        frequency:
          !previous || d.peak.at(i)! > previous.peak ? hz : previous.frequency
      });
    }
    for (const [key, observation] of observed) {
      const hz = observation.frequency;
      const cell = map.get(key) ?? {
        sum: 0,
        frames: 0,
        peak: 0,
        hits: 0,
        visits: 0,
        activeVisits: 0,
        frequency: hz
      };
      cell.sum += observation.mean * d.frames;
      cell.frames += d.frames;
      if (observation.peak > cell.peak) {
        cell.frequency = hz;
      }
      cell.peak = Math.max(cell.peak, observation.peak);
      cell.hits += observation.hits;
      cell.visits++;
      if (stage === "discovery" && observation.peak > this.threshold(hz)) {
        cell.activeVisits++;
      }
      map.set(key, cell);
      if (stage === "discovery") {
        if (this.changed(key, cell)) {
          this.eligible.add(key);
        } else {
          this.eligible.delete(key);
        }
      }
    }
  }
  clearDiscovery() {
    this.discovery.clear();
    this.eligible.clear();
  }
  private changed(key: number, d: Cell) {
    const b = this.baseline.get(key);
    if (!b) {
      return false;
    }
    const newPeak =
      d.peak > this.threshold(key * this.binHz) && d.peak > b.peak * 1.6;
    // A broad signal may fill the whole local neighborhood during baseline.
    // A sustained power increase is still a change, even when peak occupancy
    // was already 100% and the neighborhood is above the receiver noise floor.
    const powerChange =
      d.sum / d.frames > (b.sum / b.frames) * 4 && d.peak > b.peak * 1.6;
    const changedActivity =
      d.hits / d.frames - b.hits / b.frames > 0.04 &&
      d.hits / d.frames > (2 * b.hits) / b.frames &&
      d.peak > this.localNoise(key) * 10;
    return newPeak || changedActivity || powerChange;
  }
  candidates(): Candidate[] {
    const active: {key: number; rise: number; weight: number; cell: Cell}[] =
      [];
    // Group changed bins only; quiet portions of a wide search need not be
    // rescanned on every progress update on the browser's main thread.
    for (const key of this.eligible) {
      const d = this.discovery.get(key)!;
      const b = this.baseline.get(key)!;
      const base = b.sum / b.frames;
      const avg = d.sum / d.frames;
      const rise = Math.max(db(d.peak) - db(base), db(avg) - db(base));
      active.push({
        key,
        rise,
        weight: Math.max(d.peak - base, 1e-12),
        cell: d
      });
    }
    active.sort((a, b) => a.key - b.key);
    const groups: (typeof active)[] = [];
    for (const item of active) {
      const g = groups.at(-1);
      if (g && item.key - g.at(-1)!.key <= 2) {
        g.push(item);
      } else {
        groups.push([item]);
      }
    }
    return groups
      .map((g) => {
        const weight = g.reduce((s, c) => s + c.weight, 0);
        const strongest = g.reduce((a, b) => (a.weight > b.weight ? a : b));
        const low = (g[0].key - 0.5) * this.binHz;
        const high = (g.at(-1)!.key + 0.5) * this.binHz;
        const riseDb = Math.max(...g.map((c) => c.rise));
        const consistency = strongest.cell.activeVisits / strongest.cell.visits;
        return {
          id: strongest.key,
          frequency:
            g.reduce((s, c) => s + c.cell.frequency * c.weight, 0) / weight,
          low,
          high,
          bandwidth: high - low,
          riseDb,
          score: riseDb + consistency * 8,
          visits: strongest.cell.visits,
          activeVisits: strongest.cell.activeVisits,
          triggerHits: 0,
          triggerTrials: 0,
          idleHits: 0,
          idleTrials: 0,
          stableFrequency: null,
          confirmed: false
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }
  activity(candidate: Candidate, d: SearchDwell) {
    let weighted = 0;
    let weight = 0;
    for (let i = 0; i < d.peak.length; i++) {
      const hz =
        d.center + ((i - d.peak.length / 2) * d.sampleRate) / d.peak.length;
      if (
        hz < candidate.low - this.binHz ||
        hz > candidate.high + this.binHz ||
        !validFrequency(hz, d)
      ) {
        continue;
      }
      const power = d.peak.at(i)! - this.threshold(hz);
      if (power > 0) {
        weighted += hz * power;
        weight += power;
      }
    }
    return weight ? weighted / weight : null;
  }
}
export function assessCandidate(
  c: Candidate,
  frequencies: number[][],
  binHz: number
) {
  const med = (values: number[]) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  c.stableFrequency = frequencies.every((f) => f.length)
    ? Math.abs(med(frequencies[0]) - med(frequencies[1])) <=
      Math.max(2.5 * binHz, c.bandwidth * 0.1)
    : null;
  c.confirmed =
    c.triggerTrials >= 5 &&
    c.idleTrials >= 5 &&
    c.triggerHits / c.triggerTrials >= 0.8 &&
    c.idleHits / c.idleTrials <= 0.2 &&
    c.stableFrequency === true;
}
