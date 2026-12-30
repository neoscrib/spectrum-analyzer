import {
  captureCenter,
  repeaterOf,
  slotOf,
  type Assignment,
  type Repeater
} from "./capacity";
import type {DmrEvent} from "./model";
import type {ReceiverInfo} from "../sources/model";

export interface ScanWindow {
  center: number;
  frequencies: number[];
}

export function scanWindows(text: string, info: ReceiverInfo): ScanWindow[] {
  const values = new Set<number>();
  const ranges = info.frequencyRanges ?? [[info.minHz, info.maxHz]];
  for (const token of text
    .replace(/\s*MHz\b/gi, "")
    .split(/[\s,;]+/)
    .filter(Boolean)) {
    const hz = Math.round(Number(token) * 1e6);
    if (!/^\d+(?:|\.\d{1,6})$/.test(token) || hz < 100000 || hz > 7250000000) {
      throw Error(
        "Enter downlinks in MHz, separated by spaces, commas or new lines."
      );
    }
    if (!ranges.some(([lo, hi]) => lo <= hz && hz <= hi)) {
      throw Error(token + " MHz is outside this receiver’s tuning range.");
    }
    values.add(hz);
  }
  if (!values.size || values.size > 32) {
    throw Error("Enter 1–32 different downlinks.");
  }
  const half =
    Math.floor(
      Math.min(
        info.nativeRate,
        info.sampleRate,
        info.usableBandwidthHz ?? Infinity
      ) / 2
    ) - 6250;
  const sorted = [...values].sort((a, b) => a - b);
  const windows: ScanWindow[] = [];
  while (sorted.length) {
    const first = sorted[0];
    const [, end] = ranges.find(([lo, hi]) => lo <= first && first <= hi)!;
    const frequencies = sorted
      .slice(0, 8)
      .filter((hz) => hz <= end && hz - first <= 2 * half);
    sorted.splice(0, frequencies.length);
    if (!frequencies.length || info.canControl === false) {
      throw Error(
        "Discovery needs a tunable receiver with at least 12.5 kHz of usable bandwidth."
      );
    }
    // Temporary receiver indices are never used to infer site numbering.
    const repeaters = frequencies.map((hz, i) => ({hz, number: i + 1}));
    const center = captureCenter(
      {enabled: true, color: null, repeaters},
      first,
      undefined,
      info
    )!;
    windows.push({center, frequencies});
  }
  return windows;
}

interface Evidence {
  number: number;
  beacons: number;
  corroborated: number;
  matches: number;
  lastGroup?: number;
  lastLSN?: number;
}
export interface Carrier {
  hz: number;
  color: number;
  sites: number[];
  controls: number;
  rest?: number;
  voice: boolean;
  evidence: Evidence[];
}
export interface ScanReport {
  seconds: number;
  carriers: Carrier[];
}

interface Status {
  at: number;
  rest: number;
  activity: Assignment[];
}
interface Call {
  at: number;
  id: number;
  group: number;
  slot: number;
  rest?: number;
  counted: Set<number>;
}
interface Receiver {
  carrier: Carrier;
  status?: Status;
  restAt?: number;
  calls: Map<number, Call>;
}

function evidence(carrier: Carrier, lsn: number) {
  const number = repeaterOf(lsn);
  let item = carrier.evidence.find((e) => e.number === number);
  if (!item) {
    item = {number, beacons: 0, corroborated: 0, matches: 0};
    carrier.evidence.push(item);
  }
  return item;
}

// One instance per settled capture window. No correlations across retunes.
// Only checked site activity and a real group voice call with known CACH
// phase can establish an assignment. Rest may point to another carrier.
const coincidence = 0.8;

export class SiteSurvey {
  private colors = new Map<number, Map<number, Receiver>>();
  receive(e: DmrEvent, hz: number) {
    const {At: at, Color: color, Control: c, Slot: slot, Voice: v} = e;
    if (color === undefined || e.State === "rejected") {
      return;
    }
    if (!this.colors.has(color)) {
      this.colors.set(color, new Map());
    }
    const band = this.colors.get(color)!;
    if (!band.has(hz)) {
      band.set(hz, {
        carrier: {
          hz,
          color,
          sites: [],
          controls: 0,
          voice: false,
          evidence: []
        },
        calls: new Map()
      });
    }
    const r = band.get(hz)!;
    const row = r.carrier;
    if (e.State === "unsupported" || e.State === "protected") {
      return;
    }
    if (c && c.Rest >= 1 && c.Rest <= 16) {
      row.controls++;
      row.rest = c.Rest;
      r.restAt = at;
      if (c.Site !== undefined && !row.sites.includes(c.Site)) {
        row.sites.push(c.Site);
      }
      if (c.Kind === "Site status" && c.Activity) {
        r.status = {at, rest: c.Rest, activity: c.Activity};
        // An idle beacon is a hint. During a call, also require the
        // announced slot and a matching report from a different carrier.
        const paired = Array.from(band.values()).some(
          (other) =>
            other !== r &&
            other.carrier.rest === c.Rest &&
            other.restAt !== undefined &&
            Math.abs(at - other.restAt) <= coincidence
        );
        if (
          (!c.Activity.length && !slot) ||
          (slotOf(c.Rest) === slot && (!c.Activity.length || paired))
        ) {
          const hint = evidence(row, c.Rest);
          hint.beacons++;
          if (paired) {
            hint.corroborated++;
          }
        }
        for (const receiver of band.values()) {
          for (const call of receiver.calls.values()) {
            this.match(band, receiver.carrier, call, at);
          }
        }
      }
    }
    if (v?.End) {
      r.calls.delete(slot);
    }
    if (!v || v.End || !v.Group || !v.Target || !v.ID) {
      return;
    }
    const voice = /^Voice [A-F]$/.test(e.Burst);
    if (voice) {
      row.voice = true;
    }
    // Preserve a grant's rest slot for the later voice bursts, without
    // treating a header or an unrelated data burst as proof of traffic.
    if (!voice && c?.Kind !== "Voice grant") {
      return;
    }
    if (slot !== 1 && slot !== 2) {
      return;
    }
    let call = r.calls.get(slot);
    if (call?.id !== v.ID) {
      call = {
        at: -Infinity,
        id: v.ID,
        group: v.Target,
        slot,
        counted: new Set()
      };
      r.calls.set(slot, call);
    }
    if (c) {
      call.rest = c.Rest;
    }
    if (!voice) {
      return;
    }
    call.at = at;
    this.match(band, row, call, at);
  }

  private match(
    band: Map<number, Receiver>,
    row: Carrier,
    call: Call,
    at: number
  ) {
    if (Math.abs(at - call.at) > coincidence) {
      return;
    }
    const slots = new Set<number>();
    for (const {status} of band.values()) {
      if (
        !status ||
        Math.abs(at - status.at) > coincidence ||
        (call.rest !== undefined && call.rest !== status.rest)
      ) {
        continue;
      }
      for (const a of status.activity) {
        if (
          a.Group &&
          a.Target === call.group &&
          a.LSN >= 1 &&
          a.LSN <= 16 &&
          slotOf(a.LSN) === call.slot
        ) {
          slots.add(a.LSN);
        }
      }
    }
    if (slots.size !== 1) {
      return;
    }
    const [lsn] = slots;
    if (call.counted.has(lsn)) {
      return;
    }
    call.counted.add(lsn);
    const item = evidence(row, lsn);
    item.matches++;
    item.lastGroup = call.group;
    item.lastLSN = lsn;
  }

  snapshot(): Carrier[] {
    return Array.from(this.colors.values()).flatMap((band) =>
      Array.from(band.values(), (r) => r.carrier)
    );
  }
}

export interface Suggestion extends Repeater, Evidence {
  color: number;
  confidence: "High" | "Medium" | "Low" | "Conflict";
}

export function proposals(carriers: Carrier[]) {
  const seen = new Map<number, Set<number>>();
  const candidates = carriers.flatMap(({hz, color, evidence, sites}) => {
    if (!seen.has(color)) {
      seen.set(color, new Set());
    }
    for (const site of sites) {
      seen.get(color)!.add(site);
    }
    const matched = evidence.some((e) => e.matches);
    return evidence
      .filter((e) => (matched ? e.matches > 0 : e.beacons >= 2))
      .map((e) => ({hz, color, ...e}));
  });
  return candidates.map((c): Suggestion => {
    const conflict =
      seen.get(c.color)!.size > 1 ||
      candidates.some(
        (other) =>
          other !== c &&
          other.color === c.color &&
          (other.hz === c.hz || other.number === c.number) &&
          // A weak rest hint can't overrule a verified voice match.
          (!c.matches || !!other.matches)
      );
    const channelStatus = () => {
      if (conflict) {
        return "Conflict";
      }
      if (c.matches >= 2) {
        return "High";
      }
      if (c.matches) {
        return "Medium";
      }
      return "Low";
    };
    return {
      ...c,
      confidence: channelStatus()
    };
  });
}

export type AcquireSurvey = (receive: (report: ScanReport) => void) => {
  tune(w: ScanWindow): Promise<void>;
  restore(): Promise<void>;
};
export interface Progress extends ScanReport {
  index: number;
}

// The radio driver drains old reads and filters replies by configuration
// revision. Advance on settled sample time; a timer only detects a stall.
export async function runSurvey(
  acquire: AcquireSurvey,
  windows: ScanWindow[],
  seconds: number,
  signal: AbortSignal,
  publish: (progress: Progress) => void
) {
  let receive: ((report: ScanReport) => void) | undefined;
  const port = acquire((report) => receive?.(report));
  const completed: Carrier[] = [];
  try {
    for (const [index, window] of windows.entries()) {
      if (signal.aborted) {
        break;
      }
      publish({index, seconds: 0, carriers: [...completed]});
      await port.tune(window);
      if (signal.aborted) {
        break;
      }
      await new Promise<void>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout>;
        function finish() {
          clearTimeout(timer);
          receive = undefined;
          signal.removeEventListener("abort", finish);
          resolve();
        }
        function watchdog() {
          clearTimeout(timer);
          timer = setTimeout(() => {
            reject(
              Error(
                "No DMR samples received for 10 seconds. Check the receiver."
              )
            );
            finish();
          }, 10000);
        }
        signal.addEventListener("abort", finish);
        watchdog();
        receive = (report) => {
          watchdog();
          publish({
            index,
            seconds: report.seconds,
            carriers: [...completed, ...report.carriers]
          });
          if (report.seconds >= seconds) {
            completed.push(...report.carriers);
            finish();
          }
        };
      });
    }
  } finally {
    await port.restore();
  }
}
