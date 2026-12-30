import type {GpsBatch, GpsOptions} from "./model";

// Cross-realm monotonic timeline. performance.now() alone has a different
// origin in each worker. Never use these times to advance the RF clock.
export const stamp = () => performance.timeOrigin + performance.now();

export interface ReadTiming {
  sequence: number;
  submittedMs: number;
  completedMs: number;
  latencyMs: number;
  interCompletionMs?: number;
  requestedBytes: number;
  actualBytes: number;
  outstandingAfterSubmit: number;
  outstandingAtCompletion: number;
  hidden: boolean;
  queueAtEnqueue?: number;
}
export interface GpsProcessing {
  firstSample: number;
  startMs: number;
  workerGapMs?: number;
  trackingMs: number;
  searchStartMs: number;
  acquisitionMs: number;
  acquisitionWorker?: boolean;
  acquisitionError?: string;
  totalMs: number;
  heapBytes: number;
  heapGrowthBytes: number;
  limited: boolean;
  engine: string;
  // Pass the native JSON through both workers without cloning a tree twice.
  trace: string;
}
export interface GpsBlock extends GpsProcessing {
  captureStartMs: number;
  dcI: number;
  dcQ: number;
}
interface Observation {
  sample: number;
  prn: number;
  confirmed: boolean;
  dopplerHz: number;
  state: string;
}
export interface Loss {
  firstAbnormal: Observation;
  declaration: Observation;
  reason: string;
}
interface Trace {
  resetExpectedSample: number | null;
  losses: Loss[];
  observations: Observation[];
  promptPower: [number, number, number][];
  searches: {sample: number; prn: number; event: string}[];
  omitted: number;
}
interface Row extends Omit<GpsBlock, "trace"> {
  samples: number;
  trace: Trace;
  receivedMs: number;
  dispatchMs?: number;
  transfer?: ReadTiming;
  queueDepth: number;
  captureMs: number;
  powerDbfs: number;
  clippingPct: number;
  powerChangeDb?: number;
  deliveryDriftMs?: number;
}
interface Configuration {
  source: "live" | "test" | "replay";
  transport?: string;
  revision: number;
  sampleRate: number;
  center: number;
  format: string;
  gain?: number | null;
  ppm?: number;
  options: GpsOptions;
  reason: string;
}
interface Anchor {
  sample: number;
  tow: number;
}
interface ClockEvidence {
  prn: number;
  before: Anchor;
  after: Anchor;
  excessMs: number;
}
interface Capture {
  triggerSample: number;
  intervalMs: number;
  losses: Loss[];
  until: number;
  rows: Row[];
  evidence: ClockEvidence[];
  complete: boolean;
}
function distribution(rows: Row[], value: (row: Row) => number | undefined) {
  const sorted = rows
    .map(value)
    .filter((v): v is number => v !== undefined)
    .sort((a, b) => a - b);
  const at = (fraction: number) =>
    sorted[Math.ceil(sorted.length * fraction) - 1];
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: at(1)
  };
}

// 25+ seconds at the maximum GPS rate (8 MSPS, 65,536 complex/block).
// Ref-counted immutable rows; freezing a window copies only references.
const capacity = 3072;
export class GpsDiagnostics {
  private readonly ring = Array<Row>(capacity);
  private written = 0;
  private recent: Loss[] = [];
  private capture?: Capture;
  private origin?: number;
  private lastPower?: number;
  private lastSequence?: number;
  private anchors = new Map<number, Anchor>();
  private mainThread?: PerformanceObserver;
  private longTasks: {startMs: number; durationMs: number}[] = [];
  private changes: {atMs: number; sample: number; reason: string}[] = [];
  private interval = 250;
  private nextSample = 0;
  private ended = false;
  private counters = {
    triggers: 0,
    queueHighWater: 0,
    shortReads: 0,
    sequenceSkips: 0,
    repeatedOrReordered: 0,
    discarded: 0,
    overflow: 0,
    skippedWhileLoading: 0,
    sampleResets: 0,
    heapGrowths: 0,
    omittedTraceEntries: 0
  };
  private readonly config: Configuration;
  constructor(config: Configuration) {
    this.config = config;
    this.note(config.reason);
    if (
      config.source === "live" &&
      globalThis.PerformanceObserver?.supportedEntryTypes?.includes("longtask")
    ) {
      this.mainThread = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          this.longTasks.push({
            startMs: performance.timeOrigin + e.startTime,
            durationMs: e.duration
          });
          if (this.longTasks.length > 128) {
            this.longTasks.shift();
          }
        }
      });
      this.mainThread.observe({type: "longtask"});
    }
  }
  get intervalMs() {
    return this.interval;
  }
  set intervalMs(value: number) {
    if (!Number.isInteger(value) || value < 25 || value > 2000) {
      throw Error("Invalid GPS loss window");
    }
    if (this.interval !== value) {
      this.interval = value;
      this.recent = [];
      this.note(`Loss window changed to ${value} ms`);
    }
  }
  get status() {
    const c = this.capture;
    const captureState = () => {
      if (!c) {
        return "waiting";
      }
      if (c.complete) {
        return "ready";
      }
      if (this.ended) {
        return "partial";
      }
      return "collecting";
    };
    return {
      count: this.counters.triggers,
      prns: c?.losses.map((l) => l.declaration.prn) ?? [],
      triggerSeconds: c && c.triggerSample / this.config.sampleRate,
      phase: captureState(),
      remainingSeconds: c
        ? Math.max(0, (c.until - this.nextSample) / this.config.sampleRate)
        : 0,
      clockExcessMs: c && consensus(c.evidence),
      available: this.written > 0 || this.ended
    };
  }
  note(reason: string) {
    this.changes.push({atMs: stamp(), sample: this.nextSample, reason});
    if (this.changes.length > 64) {
      this.changes.shift();
    }
  }
  stop(reason: string, discarded = 0, overflow = false) {
    if (this.ended) {
      return;
    }
    this.mainThread?.disconnect();
    this.ended = true;
    this.counters.discarded += discarded;
    if (overflow) {
      this.counters.overflow++;
    }
    this.note(reason);
  }
  skipped(samples: number) {
    this.counters.skippedWhileLoading++;
    this.nextSample += samples;
  }
  private rows() {
    const n = Math.min(this.written, capacity);
    return Array.from(
      {length: n},
      (_, i) => this.ring[(this.written - n + i) % capacity]
    );
  }
  record(
    block: GpsBlock,
    samples: number,
    powerDbfs: number,
    clippingPct: number,
    captureMs: number,
    queueDepth: number,
    dispatchMs?: number,
    transfer?: ReadTiming,
    batch?: GpsBatch
  ) {
    if (this.ended || !samples) {
      return;
    }
    const receivedMs = stamp();
    const {trace: json, ...timing} = block;
    const trace: Trace = JSON.parse(json);
    const {sampleRate: fs} = this.config;
    const counters = this.counters;
    const end = block.firstSample + samples;
    this.nextSample = end;
    if (trace.resetExpectedSample !== null) {
      counters.sampleResets++;
      this.note(
        `IQ index reset: expected ${trace.resetExpectedSample}, received ${block.firstSample}`
      );
      this.recent = [];
      this.anchors.clear();
      this.lastPower = undefined;
      this.origin = undefined;
    }
    if (transfer) {
      if (transfer.actualBytes < transfer.requestedBytes) {
        counters.shortReads++;
      }
      if (this.lastSequence !== undefined) {
        const gap = transfer.sequence - this.lastSequence - 1;
        if (gap > 0) {
          counters.sequenceSkips += gap;
        }
        if (gap < 0) {
          counters.repeatedOrReordered++;
        }
      }
      this.lastSequence = transfer.sequence;
      this.origin ??= transfer.completedMs - (end / fs) * 1000;
    }
    counters.queueHighWater = Math.max(
      counters.queueHighWater,
      queueDepth,
      transfer?.queueAtEnqueue ?? 0
    );
    if (block.heapGrowthBytes) {
      counters.heapGrowths++;
    }
    counters.omittedTraceEntries += trace.omitted;
    const row: Row = {
      ...timing,
      trace,
      samples,
      receivedMs,
      dispatchMs,
      transfer,
      queueDepth,
      captureMs,
      powerDbfs,
      clippingPct,
      powerChangeDb:
        this.lastPower === undefined ? undefined : powerDbfs - this.lastPower,
      deliveryDriftMs:
        transfer && this.origin !== undefined
          ? transfer.completedMs - this.origin - (end / fs) * 1000
          : undefined
    };
    this.lastPower = powerDbfs;
    this.ring[this.written++ % capacity] = row;
    const current = this.capture;
    if (current && !current.complete && current.rows.length < capacity) {
      current.rows.push(row);
    }
    for (const loss of trace.losses.sort(
      (a, b) => a.declaration.sample - b.declaration.sample
    )) {
      if (!loss.declaration.confirmed) {
        continue;
      }
      const sample = loss.declaration.sample;
      this.recent = this.recent.filter(
        (l) =>
          sample - l.declaration.sample <= (fs * this.interval) / 1000 &&
          l.declaration.prn !== loss.declaration.prn
      );
      this.recent.push(loss);
      if (this.recent.length < 2) {
        continue;
      }
      const c = this.capture;
      if (
        c &&
        !c.complete &&
        sample - c.triggerSample <= (c.intervalMs * fs) / 1000 &&
        !c.losses.some((l) => l.declaration.prn === loss.declaration.prn)
      ) {
        const earliest = Math.min(
          ...c.losses.map((l) => l.firstAbnormal.sample)
        );
        if (loss.firstAbnormal.sample < earliest) {
          const start = loss.firstAbnormal.sample - 10 * fs;
          c.rows = this.rows().filter((r) => r.firstSample + r.samples > start);
        }
        c.losses.push(loss);
        c.until = sample + fs * 5;
      } else {
        const start =
          Math.min(...this.recent.map((l) => l.firstAbnormal.sample)) - fs * 10;
        this.capture = {
          triggerSample: sample,
          intervalMs: this.interval,
          losses: [...this.recent],
          until: sample + 5 * fs,
          rows: this.rows().filter((r) => r.firstSample + r.samples > start),
          complete: false,
          evidence: []
        };
        counters.triggers++;
      }
    }
    if (
      this.capture &&
      end >= this.capture.until &&
      this.capture.rows.at(-1) === row
    ) {
      this.capture.complete = true;
    }
    // Reacquisition and a new parity-valid HOW may take longer than the
    // post-roll. Keep just one before/after timing pair per affected PRN.
    if (batch) {
      for (const channel of batch.channels) {
        if (
          channel.tow === null ||
          !channel.bitSync ||
          channel.state !== "tracking"
        ) {
          continue;
        }
        const prn = channel.prn;
        const after = {sample: channel.sample, tow: channel.tow};
        const before = this.anchors.get(prn);
        const c = this.capture;
        const loss = c?.losses.find((l) => l.declaration.prn === prn);
        if (
          c &&
          loss &&
          before &&
          before.sample < loss.declaration.sample &&
          before.sample > loss.firstAbnormal.sample - 5 * fs &&
          after.sample > loss.declaration.sample &&
          !c.evidence.some((e) => e.prn === prn)
        ) {
          const advance = after.tow - before.tow;
          const excessMs =
            1000 *
            (advance -
              Math.round(advance / 604800) * 604800 -
              (after.sample - before.sample) / fs);
          c.evidence.push({prn, before, after, excessMs});
        }
        this.anchors.set(prn, after);
      }
    }
  }
  report(rolling = false) {
    const capture = rolling ? undefined : this.capture;
    const rows = capture?.rows ?? this.rows();
    const {sampleRate: fs} = this.config;
    const first = rows[0]?.firstSample;
    const last = rows.at(-1);
    const end = last && last.firstSample + last.samples;
    return {
      version: 1,
      receiver:
        this.config.options.signal === "l2c"
          ? "Spectrum GPS L2C"
          : "Spectrum GPS L1 C/A",
      configuration: this.config,
      clock:
        "Monotonic performance.timeOrigin + performance.now() in ms. RF indices are complex samples within this configuration. Epoch ends are exclusive.",
      limitations:
        "Host sequence and sample counters cannot prove device continuity. Completion times are JS callbacks. ADC gain readback and device loss/overwrite/duplicate counters unavailable. Clock excess includes propagation and oscillator drift.",
      detector: {
        cn0MinDbHz: 27,
        carrierLockAbove: 0.55,
        absFilteredDllBelowChips: 0.3,
        confirmedScore: 500,
        graceEpochs: this.config.options.signal === "l2c" ? 50 : 1000,
        badIncrement: this.config.options.signal === "l2c" ? 20 : 1,
        goodDecrement: this.config.options.signal === "l2c" ? 100 : 5,
        lossAbove: 700
      },
      promptPowerColumns: [
        "endSample",
        "prn",
        this.config.options.signal === "l2c"
          ? "squaredPrompt20ms"
          : "meanSquaredPrompt10Epochs"
      ],
      counters: {...this.counters},
      changes: this.changes,
      mainThreadLongTasks: this.mainThread ? this.longTasks : undefined,
      firstSample: first,
      endSample: end,
      event: capture && {
        triggerSample: capture.triggerSample,
        intervalMs: capture.intervalMs,
        losses: capture.losses,
        complete: capture.complete,
        preSeconds:
          (Math.min(...capture.losses.map((l) => l.firstAbnormal.sample)) -
            first) /
          fs,
        postSeconds:
          end === undefined
            ? 0
            : (end -
                Math.max(...capture.losses.map((l) => l.declaration.sample))) /
              fs,
        clockEvidence: capture.evidence,
        clockExcessMs: consensus(capture.evidence)
      },
      latencyMs: {
        capture: distribution(rows, (r) => r.captureMs),
        decoder: distribution(rows, (r) => r.totalMs),
        trackingAndIngest: distribution(rows, (r) => r.trackingMs),
        acquisition: distribution(rows, (r) => r.acquisitionMs),
        workerGap: distribution(rows, (r) => r.workerGapMs),
        read: distribution(rows, (r) => r.transfer?.latencyMs),
        interCompletion: distribution(
          rows,
          (r) => r.transfer?.interCompletionMs
        )
      },
      blocks: rows
    };
  }
}

// Require agreement on multiple independent PRNs. This is evidence only,
// never an instruction to patch samples or alter the navigation clock.
function consensus(pairs: ClockEvidence[]) {
  const values = pairs.map((p) => p.excessMs).sort((a, b) => a - b);
  const group = values.filter(
    (x) => Math.abs(x - values[Math.floor(values.length / 2)]) < 0.5
  );
  if (group.length >= 2 && group.length > values.length / 2) {
    return group.reduce((a, b) => a + b, 0) / group.length;
  }
}
