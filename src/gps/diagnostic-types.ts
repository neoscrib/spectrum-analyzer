import type {Distribution} from "./timing-statistics";
import type {GpsOptions} from "./model";

export interface ReadTiming {
  sequence: number;
  submittedMs: number;
  completedMs: number;
  latencyMs: number;
  interCompletionMs?: number | undefined;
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
  workerGapMs?: number | undefined;
  trackingMs: number;
  searchStartMs: number;
  acquisitionMs: number;
  acquisitionWorker?: boolean;
  acquisitionError?: string | undefined;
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

export interface Trace {
  resetExpectedSample: number | null;
  losses: Loss[];
  observations: Observation[];
  promptPower: [number, number, number][];
  searches: {sample: number; prn: number; event: string}[];
  omitted: number;
}

export interface Row extends Omit<GpsBlock, "trace"> {
  samples: number;
  trace: Trace;
  receivedMs: number;
  dispatchMs?: number | undefined;
  transfer?: ReadTiming | undefined;
  queueDepth: number;
  captureMs: number;
  powerDbfs: number;
  clippingPct: number;
  powerChangeDb?: number | undefined;
  deliveryDriftMs?: number | undefined;
}

export interface Configuration {
  source: "live" | "test" | "replay";
  transport?: string | undefined;
  revision: number;
  sampleRate: number;
  center: number;
  format: string;
  gain?: number | null;
  ppm?: number;
  options: GpsOptions;
  reason: string;
}

export interface Anchor {
  sample: number;
  tow: number;
}

export interface ClockEvidence {
  prn: number;
  before: Anchor;
  after: Anchor;
  excessMs: number;
}

export interface Capture {
  triggerSample: number;
  intervalMs: number;
  losses: Loss[];
  until: number;
  rows: Row[];
  evidence: ClockEvidence[];
  complete: boolean;
}

export interface DiagnosticsReport {
  version: number;
  receiver: string;
  configuration: Configuration;
  clock: string;
  limitations: string;
  detector: {
    cn0MinDbHz: number;
    carrierLockAbove: number;
    absFilteredDllBelowChips: number;
    confirmedScore: number;
    graceEpochs: number;
    badIncrement: number;
    goodDecrement: number;
    lossAbove: number;
  };
  promptPowerColumns: string[];
  counters: {
    triggers: number;
    queueHighWater: number;
    shortReads: number;
    sequenceSkips: number;
    repeatedOrReordered: number;
    discarded: number;
    overflow: number;
    skippedWhileLoading: number;
    sampleResets: number;
    heapGrowths: number;
    omittedTraceEntries: number;
  };
  changes: {atMs: number; sample: number; reason: string}[];
  mainThreadLongTasks: {startMs: number; durationMs: number}[] | undefined;
  firstSample: number | undefined;
  endSample: number | undefined;
  event:
    | {
        triggerSample: number;
        intervalMs: number;
        losses: Loss[];
        complete: boolean;
        preSeconds: number;
        postSeconds: number;
        clockEvidence: ClockEvidence[];
        clockExcessMs: number | undefined;
      }
    | undefined;
  latencyMs: {
    capture: Distribution;
    decoder: Distribution;
    trackingAndIngest: Distribution;
    acquisition: Distribution;
    workerGap: Distribution;
    read: Distribution;
    interCompletion: Distribution;
  };
  blocks: Row[];
}
export interface DiagnosticsStatus {
  count: number;
  prns: number[];
  triggerSeconds: number | undefined;
  phase: string;
  remainingSeconds: number;
  clockExcessMs: number | undefined;
  available: boolean;
}
