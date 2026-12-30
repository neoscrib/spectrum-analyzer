import {captureCenter} from "./capacity";
import type {ReceiverInfo} from "../sources/model";
import type {Carrier, ScanReport} from "./discovery";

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
    const first = sorted[0]!;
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

export type AcquireSurvey = (receive: (report: ScanReport) => void) => {
  tune(w: ScanWindow): Promise<void>;
  restore(): Promise<void>;
};

export interface Progress extends ScanReport {
  index: number;
}

// The radio driver drains old reads and filters replies by configuration
// revision. Advance on settled sample time; a timer only detects a stall.
export const runSurvey = async (
  acquire: AcquireSurvey,
  windows: ScanWindow[],
  seconds: number,
  signal: AbortSignal,
  publish: (progress: Progress) => void
): Promise<void> => {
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
        const finish = () => {
          clearTimeout(timer);
          receive = undefined;
          signal.removeEventListener("abort", finish);
          resolve();
        };
        const watchdog = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            reject(
              Error(
                "No DMR samples received for 10 seconds. Check the receiver."
              )
            );
            finish();
          }, 10000);
        };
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
};
