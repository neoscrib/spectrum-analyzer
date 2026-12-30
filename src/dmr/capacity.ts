import type {ReceiverInfo} from "../sources/model";
import {own} from "../own";
import type {DmrBatch, DmrControls, DmrEvent} from "./model";
import {audibleTalkgroup} from "../p25/audio";

export interface Repeater {
  number: number;
  hz: number;
}
export interface CapacityPlan {
  enabled: boolean;
  color: number | null;
  repeaters: Repeater[];
}
export interface Assignment {
  LSN: number;
  Group: boolean;
  Target: number;
}
export interface CapacityMessage {
  Rest: number;
  Site?: number;
  Kind: "Site status" | "Short LC" | "Neighbors" | "Voice grant";
  Activity?: Assignment[];
}
export interface CapacityStatus {
  following: boolean;
  center: number;
  monitored: Repeater[];
  color?: number | undefined;
  site?: number | undefined;
  rest?: number | undefined;
  last?: number | undefined;
  heardOn?: number | undefined;
  blocks: number;
  activity: Assignment[];
  moves: {at: number; rest: number}[];
  locked: boolean;
  dwell: number;
  searching: boolean;
}

export const validatePlan = (plan: CapacityPlan): void => {
  if (
    !plan ||
    typeof plan.enabled !== "boolean" ||
    !Array.isArray(plan.repeaters) ||
    plan.repeaters.length > 8 ||
    (plan.color !== null &&
      (!Number.isInteger(plan.color) || plan.color < 0 || plan.color > 15))
  ) {
    throw Error("Choose a color code from 0 to 15 or Auto.");
  }
  if (plan.enabled && !plan.repeaters.length) {
    throw Error("Enter at least one repeater downlink.");
  }
  const ids = new Set<number>();
  const frequencies = new Set<number>();
  for (const r of plan.repeaters) {
    if (
      !r ||
      !Number.isInteger(r.number) ||
      r.number < 1 ||
      r.number > 8 ||
      !Number.isSafeInteger(r.hz) ||
      r.hz < 100000 ||
      r.hz > 7250000000
    ) {
      throw Error("Check the repeater number (1–8) and downlink in MHz.");
    }
    if (ids.has(r.number) || frequencies.has(r.hz)) {
      throw Error("Use each repeater number and frequency only once.");
    }
    ids.add(r.number);
    frequencies.add(r.hz);
  }
};

export const repeaterOf = (lsn: number): number => Math.ceil(lsn / 2);
export const slotOf = (lsn: number): 1 | 2 => (lsn % 2 ? 1 : 2);
export const mapped = (
  plan: CapacityPlan | undefined,
  frequency: number
): boolean => !!plan?.enabled && plan.repeaters.some((r) => r.hz === frequency);
export const downlink = (plan: CapacityPlan, lsn: number): number | undefined =>
  plan.repeaters.find((r) => r.number === repeaterOf(lsn))?.hz;
export const channelSet = (
  plan: CapacityPlan | undefined,
  frequency: number,
  center: number,
  width: number
): Repeater[] => {
  if (!mapped(plan, frequency)) {
    return [{number: 0, hz: frequency}];
  }
  return plan!.repeaters
    .filter((r) => Math.abs(r.hz - center) + 6250 <= width / 2)
    .sort((a, b) => a.number - b.number);
};

// Each RF demodulator has its own CACH and burst clock. Only combine the
// resulting checked control reports here, in capture time, across carriers.
const lostAfter = 5.5;
export class CapacityTracker {
  private last?: number | undefined;
  private rest?: number | undefined;
  private site: number | undefined;
  private color?: number | undefined;
  private heardOn?: number | undefined;
  private since = 0;
  private blocks = 0;
  private activity: Assignment[] = [];
  private activityAt = -Infinity;
  private moves: CapacityStatus["moves"] = [];
  private pending:
    | {rest: number; color: number; at: number; site?: number | undefined}
    | undefined;
  constructor(
    private following: boolean,
    color: number | null
  ) {
    if (following && color !== null) {
      this.color = color;
    }
  }
  accepts(color?: number): boolean {
    return !this.following || this.color === undefined || color === this.color;
  }
  retuned(now: number): void {
    this.since = now;
    this.pending = undefined;
    this.activity = [];
  }
  receive(e: DmrEvent, frequency: number): void {
    const c = e.Control;
    const color = e.Color;
    if (
      !c ||
      color === undefined ||
      c.Rest < 1 ||
      c.Rest > 16 ||
      !this.accepts(color) ||
      e.State === "rejected"
    ) {
      return;
    }
    if (c.Kind === "Site status") {
      this.blocks++;
    }
    if (this.last !== undefined && e.At < this.last) {
      return;
    }
    // Require corroboration before acting on a changed slot, including a
    // short LC whose integrity check is only eight bits.
    if (
      this.rest !== c.Rest ||
      this.color !== color ||
      e.At - (this.last ?? -Infinity) > lostAfter
    ) {
      const paired =
        this.pending?.rest === c.Rest &&
        this.pending.color === color &&
        e.At - this.pending.at <= lostAfter;
      if (!paired && c.Kind !== "Voice grant") {
        this.pending = {rest: c.Rest, color, at: e.At, site: c.Site};
        return;
      }
      if (this.rest !== c.Rest || this.color !== color) {
        if (this.color !== color) {
          this.site = undefined;
        }
        this.moves = [{at: e.At, rest: c.Rest}, ...this.moves.slice(0, 7)];
        this.activity = [];
      }
      this.rest = c.Rest;
      this.color = color;
      if (paired && this.pending?.site !== undefined) {
        this.site = this.pending.site;
      }
    }
    this.pending = undefined;
    this.heardOn = frequency;
    this.last = e.At;
    if (c.Site !== undefined) {
      this.site = c.Site;
    }
    if (c.Activity !== undefined) {
      this.activityAt = e.At;
      this.activity = c.Activity;
    }
  }
  snapshot(now: number, center: number, monitored: Repeater[]): CapacityStatus {
    const locked = this.last !== undefined && now - this.last < lostAfter;
    return {
      following: this.following,
      center,
      monitored,
      color: this.color,
      site: this.site,
      rest: this.rest,
      last: this.last,
      heardOn: this.heardOn,
      blocks: this.blocks,
      locked,
      activity: locked && now - this.activityAt < 2.3 ? this.activity : [],
      moves: this.moves,
      dwell: now - this.since,
      searching: now - Math.max(this.since, this.last ?? 0) >= lostAfter
    };
  }
}

export type TuneRequest = {hz: number; reason: "call" | "rest" | "search"};
// A 2.4 MSPS receiver can already hear both slots of every mapped in-band
// carrier. Move hardware only for a target beyond that window.
export const nextTune = (
  plan: CapacityPlan,
  b: DmrBatch,
  controls?: DmrControls
): TuneRequest | undefined => {
  const c = b.capacity;
  if (
    !c?.following ||
    !mapped(plan, b.frequency) ||
    b.source === "replay" ||
    c.dwell < 1.2
  ) {
    return;
  }
  const heard = (hz: number) => c.monitored.some((r) => r.hz === hz);
  const wanted = (group: boolean, target: number) =>
    !controls ||
    (group
      ? (own(controls.listen, target) ?? controls.defaultListen)
      : controls.privateCalls);
  if (
    b.calls?.some(
      (v) =>
        !v.Suppression &&
        (!v.End || b.seconds - v.last < 0.45) &&
        wanted(v.Group, v.Target) &&
        (!controls || audibleTalkgroup(v.Lane, controls.mix))
    )
  ) {
    return;
  }
  if (c.locked) {
    for (const a of c.activity) {
      const hz = downlink(plan, a.LSN);
      if (
        hz &&
        !heard(hz) &&
        wanted(a.Group, a.Target) &&
        (!controls || audibleTalkgroup(a.LSN, controls.mix))
      ) {
        return {hz, reason: "call"};
      }
    }
    const hz = c.rest && downlink(plan, c.rest);
    if (hz && !heard(hz)) {
      return {hz, reason: "rest"};
    }
  }
  if (c.searching) {
    // After a long call outside the rest window its last report can be
    // stale. Try it once before resuming the round-robin search.
    const rest = c.rest && downlink(plan, c.rest);
    if (
      rest &&
      !heard(rest) &&
      b.calls?.some(
        (v) =>
          heard(v.frequency) && v.bursts > 0 && v.last >= b.seconds - c.dwell
      )
    ) {
      return {hz: rest, reason: "rest"};
    }
    const order = plan.repeaters.slice().sort((a, b) => a.number - b.number);
    const current = order.findIndex((r) => r.hz === b.frequency);
    for (let i = 1; i < order.length; i++) {
      const r = order[(current + i) % order.length]!;
      if (!heard(r.hz)) {
        return {hz: r.hz, reason: "search"};
      }
    }
  }
};

// Include as many repeaters as the receiver can sample, preferring to
// keep the rest channel during a traffic hop. Leave room near DC and edges.
export const captureCenter = (
  plan: CapacityPlan,
  target: number,
  rest: number | undefined,
  info: ReceiverInfo
): number | undefined => {
  const width = Math.min(
    info.sampleRate,
    info.nativeRate,
    info.usableBandwidthHz ?? Infinity
  );
  const half = Math.floor(width / 2) - 6250;
  const ranges = info.frequencyRanges ?? [[info.minHz, info.maxHz]];
  const usable = ranges.find(([lo, hi]) => lo <= target && target <= hi);
  if (!usable || half < 0 || info.canControl === false) {
    return;
  }
  const hz = plan.repeaters.map((r) => r.hz);
  if (!hz.includes(target)) {
    return;
  }
  const candidates = new Set<number>();
  for (const f of hz) {
    for (const center of [
      target,
      f + 100000,
      f - 100000,
      f + half,
      f - half,
      Math.round((f + target) / 2)
    ]) {
      candidates.add(Math.max(usable[0], Math.min(center, usable[1])));
    }
  }
  let best: number | undefined;
  let score = -Infinity;
  for (const center of candidates) {
    if (Math.abs(center - target) > half) {
      continue;
    }
    const inside = hz.filter((h) => Math.abs(center - h) <= half);
    const margin = Math.min(...inside.map((h) => half - Math.abs(h - center)));
    const scoreHere =
      (rest && inside.includes(rest) ? 20 : 0) +
      inside.length * 2 +
      (inside.every((h) => Math.abs(h - center) >= 25000) ? 1 : 0) +
      margin / width;
    if (scoreHere > score) {
      score = scoreHere;
      best = center;
    }
  }
  return best;
};
