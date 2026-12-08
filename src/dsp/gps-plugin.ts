import { loadGpsWasm } from "./gps-wasm";
import { GpsSearchScheduler } from "../gps/scheduler";
import type { Settings } from "../model";
import type { DecoderInput } from "../meteor/model";
import type { DecoderEvent } from "../types";
import type { DecoderPlugin } from "./plugins";
import { GPS_L1, type GpsBatch } from "../gps/model";

export async function gpsPlugin(
  s: Settings,
  input?: DecoderInput,
): Promise<DecoderPlugin> {
  const {
    module: { GpsReceiver },
    engine,
  } = await loadGpsWasm();
  const fs = input?.sampleRate ?? s.sampleRate;
  const format = input?.format ?? "cu8";
  // The date resolves the 1024-week era only. Position, TOW and receiver sample
  // clock are recovered from RF; host time is never a pseudorange measurement.
  const referenceTime =
    input?.referenceTime ??
    (input?.replay ? undefined : new Date().toISOString());
  const approximateWeek = referenceTime
    ? Math.floor((Date.parse(referenceTime) - Date.UTC(1980, 0, 6)) / 604800000)
    : undefined;
  const native = new GpsReceiver(
    JSON.stringify({ ...s.gps, approximateWeek }),
    fs,
    GPS_L1 - s.center,
    { cu8: 0, cs16: 1, cf32: 2 }[format],
  );
  let last = -Infinity,
    processingMs = 0,
    acquisitionMs = 0;
  const scheduler = new GpsSearchScheduler();
  let expected: number | undefined;
  function publish(force = false): DecoderEvent[] {
    if (!force && next - last < fs * 0.5) return [];
    const batch: GpsBatch = JSON.parse(native.status());
    batch.source = input?.replay ? "replay" : "live";
    batch.referenceTime = referenceTime;
    batch.input = {
      format,
      sampleRate: fs,
      center: s.center,
      referenceTime,
      metadata: input?.metadata,
    };
    batch.processingMs = processingMs;
    batch.acquisitionMs = acquisitionMs;
    batch.runtime = {
      engine,
      acquisitionLimited: scheduler.limited,
      acquisitionCells: scheduler.cells,
      acquisitionBudgetMs: scheduler.budgetMs,
    };
    last = next;
    return [{ type: "telemetry", protocol: "gps", batch }];
  }
  let next = 0;
  return {
    process(iq, firstSample) {
      const start = performance.now();
      const count = native.process(iq, firstSample);
      if (expected !== undefined && expected !== firstSample) scheduler.reset();
      const searching = performance.now();
      if (input?.replay) native.search(s.gps.workBudget);
      else
        scheduler.run(
          (count / fs) * 1000,
          searching - start,
          s.gps.workBudget,
          () => native.search(1),
        );
      acquisitionMs += performance.now() - searching;
      processingMs += performance.now() - start;
      next = firstSample + count;
      expected = next;
      return publish();
    },
    finish: () => publish(true),
    dispose: () => native.free(),
  };
}
