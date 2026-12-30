import {persistGpsCache} from "./gps/cache";
import {liveInput, type DecoderInput} from "./meteor/model";
import type {Settings} from "./model";
import type {WorkerOut} from "./types";
import type {NfmMonitorConfig} from "./presets/model";
import type {RadioRuntime} from "./radio-runtime";
import {speechFrame} from "./radio-output";

export const init = async (
  runtime: RadioRuntime,
  settings: Settings,
  monitor: NfmMonitorConfig | null = null,
  input: DecoderInput = liveInput
): Promise<void> => {
  runtime.session.onSpeechEnd("Input changed");
  runtime.speechEpoch = String(++runtime.speechGeneration);
  runtime.speechInput = input;
  const reference = Date.parse(input.referenceTime ?? "");
  runtime.speechReference = Number.isFinite(reference) ? reference : undefined;
  runtime.settings = settings;
  runtime.meteorAppliedBias = undefined;
  runtime.worker = new Worker(
    new URL("./dsp/capture.worker.ts", import.meta.url),
    {type: "module"}
  );
  runtime.resetGps(settings, runtime.revision + 1, "Receiver initialized");
  const worker = runtime.worker;
  const ready = new Promise<void>((resolve, reject) => {
    runtime.readyReject = reject;
    worker.onerror = (e) => {
      const message = e.message || "The DSP worker failed.";
      reject(Error(message));
      runtime.fail(message);
    };
    worker.onmessage = ({data}: MessageEvent<WorkerOut>) => {
      if (runtime.worker !== worker) {
        return;
      }
      if (data.type === "ready") {
        resolve();
        return;
      }
      if (data.type === "error") {
        reject(Error(data.message));
        runtime.fail(data.message);
        return;
      }
      runtime.busy = false;
      if (
        data.search &&
        data.revision === runtime.revision &&
        data.search.id === runtime.searchMeasurement?.id
      ) {
        const measurement = runtime.searchMeasurement!;
        if (data.search?.settled && !measurement.settled) {
          measurement.settled = true;
          measurement.onSettled();
        }
        if (data.search?.result) {
          measurement.resolve(data.search.result);
        }
      }
      for (const event of data.events) {
        if (
          event.type === "telemetry" &&
          event.protocol === "meteor" &&
          event.status.bias
        ) {
          runtime.meteorAppliedBias = event.status.bias.appliedHz;
        }
      }
      if (data.recording?.id === runtime.recordingId) {
        runtime.recorder?.push(data.recording.data);
      }
      if (data.revision === runtime.revision) {
        if (runtime.gpsDiagnostics && data.samples) {
          const telemetry = data.events.find(
            (e) => e.type === "telemetry" && e.protocol === "gps"
          );
          if (
            telemetry?.type === "telemetry" &&
            telemetry.protocol === "gps" &&
            telemetry.batch.cacheUpdates
          ) {
            persistGpsCache(telemetry.batch);
            delete telemetry.batch.cacheUpdates;
          }
          if (data.gps) {
            runtime.gpsDiagnostics.record(
              data.gps,
              data.samples,
              data.rms,
              data.clipping,
              data.elapsed,
              runtime.queue.length,
              runtime.dispatched,
              runtime.currentRead,
              telemetry?.type === "telemetry" && telemetry.protocol === "gps"
                ? telemetry.batch
                : undefined
            );
          } else {
            runtime.gpsDiagnostics.skipped(data.samples);
          }
        }
        if (runtime.recorder?.state.phase === "recording") {
          runtime.audioCapture?.push(data);
        }
        speechFrame(runtime, data);
        runtime.session.onFrame(data, runtime.queue.length);
      }
      runtime.pump();
      const resume = runtime.resumeTest;
      runtime.resumeTest = undefined;
      resume?.();
    };
  });
  const timeout = setTimeout(
    () =>
      runtime.readyReject?.(
        Error("WASM initialization timed out. Reload the page and try again.")
      ),
    12000
  );
  runtime.post({
    type: "init",
    plots: runtime.plots,
    settings,
    revision: ++runtime.revision,
    p25Policy: runtime.p25Policy,
    spectrum: runtime.spectrumEnabled,
    multiplex: runtime.multiplexEnabled,
    speech: runtime.speechEnabled,
    input: {
      ...input,
      // Distinguish separate connections even for identical receiver models.
      receiverId:
        input.receiverId ??
        (runtime.device
          ? runtime.device.info.name +
            "-" +
            crypto.getRandomValues(new Uint32Array(2)).join("-")
          : undefined),
      gpsCache: runtime.gpsCache(settings)
    },
    monitor
  });
  try {
    await ready;
  } finally {
    clearTimeout(timeout);
    runtime.readyReject = undefined;
  }
};

export const configure = (
  runtime: RadioRuntime,
  settings: Settings,
  monitor: NfmMonitorConfig | null = null,
  recenter = false
): void => {
  runtime.session.onSpeechEnd("Receiver retuned");
  runtime.speechEpoch = String(++runtime.speechGeneration);
  if (!recenter) {
    runtime.speechReference = undefined;
  }
  runtime.resetGps(
    settings,
    runtime.revision + 1,
    `Configuration changed from ${runtime.settings?.center} Hz, gain ${runtime.settings?.gain ?? "auto"}, ${runtime.settings?.ppm} ppm`
  );
  runtime.queue = [];
  runtime.meteorAppliedBias = undefined;
  runtime.settings = settings;
  const revision = ++runtime.revision;
  runtime.post(
    recenter
      ? {type: "recenter", settings, revision}
      : {
          type: "configure",
          settings,
          revision,
          monitor,
          gpsCache: runtime.gpsCache(settings)
        }
  );
};
