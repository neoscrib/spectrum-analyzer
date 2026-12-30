import {iqFormatCode} from "../meteor/input";
import type {GpsProcessing} from "../gps/diagnostics";
import {loadGpsWasm} from "./gps-wasm";
import {LiveSearch} from "./gps-search";
import {GpsSearchScheduler} from "../gps/scheduler";
import type {Settings} from "../model";
import type {DecoderInput} from "../meteor/model";
import type {DecoderEvent} from "../types";
import type {DecoderPlugin} from "./plugins";
import {gpsFrequency, type GpsBatch} from "../gps/model";

export const gpsPlugin = async (
  s: Settings,
  input?: DecoderInput
): Promise<DecoderPlugin> => {
  const {
    module: {GpsReceiver},
    memory,
    compiled,
    engine
  } = await loadGpsWasm();
  const fs = input?.sampleRate ?? s.sampleRate;
  const format = input?.format ?? "cu8";
  // Date resolves the week era and checks cache freshness. Position, TOW and sample
  // clock are recovered from RF; host time is never a pseudorange measurement.
  const referenceTime =
    input?.referenceTime ??
    (input?.replay ? undefined : new Date().toISOString());
  const approximateWeek = referenceTime
    ? Math.floor((Date.parse(referenceTime) - Date.UTC(1980, 0, 6)) / 604800000)
    : undefined;
  const config = JSON.stringify({...s.gps, approximateWeek});
  const native = new GpsReceiver(
    config,
    fs,
    gpsFrequency(s.gps) - s.center,
    iqFormatCode(format)
  );
  const restoredEphemerides =
    !input?.replay && input?.gpsCache !== undefined
      ? native.restore_ephemerides(
          input.gpsCache.current,
          Date.now(),
          input.gpsCache.other
        )
      : undefined;
  const session = crypto.randomUUID();
  const hardware =
    input?.receiverId ??
    (input?.metadata?.global as Record<string, unknown>)?.["core:hw"];
  const receiverId =
    typeof hardware === "string"
      ? hardware
      : (input?.replay ? "recording" : "source") + "-" + session;
  let last = -Infinity;
  let processingMs = 0;
  let acquisitionMs = 0;
  const scheduler = new GpsSearchScheduler();
  let worker = input?.replay
    ? undefined
    : new LiveSearch({
        type: "init",
        compiled,
        acceleration: s.acceleration,
        engine,
        config,
        sampleRate: fs
      });
  let fallback: string | undefined;
  let expected: number | undefined;
  const publish = (force = false): DecoderEvent[] => {
    if (!force && next - last < fs * 0.5) {
      return [];
    }
    const batch: GpsBatch = JSON.parse(native.status());
    batch.source = input?.replay ? "replay" : "live";
    batch.referenceTime = referenceTime;
    batch.input = {
      format,
      sampleRate: fs,
      center: s.center,
      referenceTime,
      metadata: input?.metadata
    };
    batch.observations = batch.channels.map((c) => {
      const used = batch.fix?.satellites.find((row) => row.prn === c.prn);
      return {
        constellation: "GPS",
        signal: s.gps.signal,
        carrierHz: gpsFrequency(s.gps),
        receiverId,
        clockDomain: session + "-" + batch.gaps,
        prn: c.prn,
        sample: c.sample,
        sampleRate: fs,
        gpsWeek: c.gpsWeek,
        transmitTow: c.tow,
        codePhaseChips: c.codePhaseChips,
        dopplerHz: c.dopplerHz,
        pseudorangeM: used?.pseudorangeM ?? null,
        satelliteClockS: used?.satelliteClockS ?? null
      };
    });
    batch.processingMs = processingMs;
    batch.acquisitionMs = acquisitionMs;
    const search = worker ?? scheduler;
    const signalSource = () => {
      if (input?.replay) {
        return "replay";
      }
      if (worker) {
        return "worker";
      }
      return "fallback";
    };
    batch.runtime = {
      restoredEphemerides,
      acquisitionMode: signalSource(),
      acquisitionError: fallback,
      engine,
      acquisitionLimited: search.limited,
      acquisitionCells: search.cells,
      acquisitionBudgetMs: search.budgetMs
    };
    last = next;
    return [{type: "telemetry", protocol: "gps", batch}];
  };
  let next = 0;
  let heap = memory.buffer.byteLength;
  let finished: number | undefined;
  let block: GpsProcessing | undefined;
  return {
    process(iq, firstSample) {
      const start = performance.now();
      const count = native.process(iq, firstSample);
      if (expected !== undefined && expected !== firstSample) {
        scheduler.reset();
      }
      const searching = performance.now();
      let remoteMs = 0;
      let searchStartMs = performance.timeOrigin + searching;
      if (worker) {
        try {
          const reply = worker.tick(
            native,
            firstSample + count,
            (count / fs) * 1000,
            s.gps.workBudget
          );
          if (reply) {
            remoteMs = reply.elapsedMs;
            searchStartMs = reply.startedMs;
          }
        } catch (error) {
          fallback = error instanceof Error ? error.message : String(error);
          worker.dispose();
          worker = undefined;
          native.cancel_remote();
        }
      }
      if (input?.replay) {
        native.search(s.gps.workBudget);
      } else if (!worker) {
        scheduler.run(
          (count / fs) * 1000,
          searching - start,
          s.gps.workBudget,
          () => native.search(1)
        );
      }
      const searched = performance.now();
      const searchMs = worker ? remoteMs : searched - searching;
      acquisitionMs += searchMs;
      processingMs += searched - start + remoteMs;
      next = firstSample + count;
      expected = next;
      const events = publish();
      const trace = native.diagnostics();
      const heapBytes = memory.buffer.byteLength;
      const end = performance.now();
      block = {
        firstSample,
        engine,
        trace,
        startMs: performance.timeOrigin + start,
        workerGapMs: finished === undefined ? undefined : start - finished,
        trackingMs: searching - start,
        searchStartMs,
        acquisitionMs: searchMs,
        acquisitionWorker: !!worker,
        acquisitionError: fallback,
        totalMs: end - start,
        heapBytes,
        heapGrowthBytes: heapBytes - heap,
        limited: worker?.limited ?? (!input?.replay && scheduler.limited)
      };
      heap = heapBytes;
      finished = end;
      return events;
    },
    gpsDiagnostics: () => block,
    finish: () => publish(true),
    dispose() {
      worker?.dispose();
      native.free();
    }
  };
};
