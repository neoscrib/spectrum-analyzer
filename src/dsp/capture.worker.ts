import {transformTrial, type TransformTrial} from "../gpu/trial";
import {drainReports, report} from "../gpu/runtime";
import {decoderTransfers} from "./decoder-events";
import {liveInput, type DecoderInput} from "../meteor/model";
import {iqStride, iqValue} from "../meteor/input";
import {FFT_SIZE, validateSettings, type Settings} from "../model";
import type {WorkerIn, WorkerOut} from "../types";
import type {P25Policy} from "../p25/model";
import type {NfmMonitorConfig} from "../presets/model";
import {spectrum} from "./spectrum";
import {DecoderHost} from "./decoder-host";
import {SearchSampler} from "../find-frequency/sampler";
import {generatedReceiver} from "../sources/provenance";
import {defaultPlots, SpectrumClock} from "../plot-settings";

const host = new DecoderHost();
let settings: Settings;
let spectrumEnabled = true;
let input: DecoderInput = liveInput;
let samplesProcessed = 0;
let revision = 0;
let plots = defaultPlots;
const spectrumClock = new SpectrumClock();
let recordingId = 0;
let multiplexEnabled = false;
let speechEnabled = false;
let policy: P25Policy = {defaultListen: true, rules: []};
let loading = Promise.resolve();
let configuring = Promise.resolve();
let configuration = 0;
let closed = false;
let search: SearchSampler | undefined;
let displayFFT: TransformTrial | undefined;
let searchFFT: TransformTrial | undefined;
const display = async (iq: Uint8Array) => {
  if (
    input.format !== "cu8" ||
    iq.length < FFT_SIZE * 2 ||
    settings.acceleration === "cpu"
  ) {
    return spectrum(iq, FFT_SIZE, input.format);
  }
  const trial = (displayFFT ??= transformTrial(
    settings.acceleration,
    "display"
  ));
  const start = performance.now();
  const gpu = trial.ready;
  if (gpu) {
    try {
      const bins = await gpu.run(iq.subarray(-FFT_SIZE * 2));
      trial.record("gpu", start);
      return bins;
    } catch (e) {
      trial.fail(e);
    }
  }
  const bins = spectrum(iq, FFT_SIZE);
  trial.record("cpu", start);
  return bins;
};
const send = (message: WorkerOut, transfer: Transferable[] = []) => {
  postMessage(message, transfer);
};
const configure = (
  s: Settings,
  nextRevision: number,
  monitor: NfmMonitorConfig | null = null,
  reportErrors = false
) => {
  validateSettings(s);
  settings = s;
  search = undefined;
  revision = nextRevision;
  samplesProcessed = 0;
  spectrumClock.reset();
  const current = ++configuration;
  configuring = host.configure(
    s,
    policy,
    monitor,
    multiplexEnabled,
    input,
    speechEnabled,
    plots.multiplex
  );
  // A slow first download must not back up USB/FFT/recording. During loading,
  // live buffers still flow through capture, with decoding starting when ready.
  if (reportErrors) {
    void configuring.catch((error) => {
      if (!closed && current === configuration) {
        send({
          type: "error",
          message: error instanceof Error ? error.message : String(error)
        });
      }
    });
  }
  return configuring;
};
const process = async (data?: ArrayBuffer) => {
  const start = performance.now();
  // Transfer to the decoder and back; never clone the high-rate CU8 stream.
  if (!data) {
    await configuring;
  } // Test-source generation lives in the decoder.
  const result =
    data && (settings.decoder === "none" || !host.ready)
      ? {data, events: []}
      : await host.request(
          data
            ? {type: "process", data, firstSample: samplesProcessed}
            : {type: "test", firstSample: samplesProcessed}
        );
  if (!result) {
    throw Error("The decoder did not return its input buffer.");
  }
  if ("acceleration" in result) {
    result.acceleration?.forEach(report);
  }
  const iq = new Uint8Array(result.data);
  let origin: "replay" | "test" | "live";
  if (input.replay) {
    origin = "replay";
  } else if (!data || generatedReceiver(input.metadata)) {
    origin = "test";
  } else {
    origin = "live";
  }
  for (const event of result.events) {
    if (
      event.type === "telemetry" &&
      (event.protocol === "nxdn" ||
        event.protocol === "dmr" ||
        event.protocol === "ais" ||
        event.protocol === "goes")
    ) {
      event.batch.source = origin;
    }
  }
  for (const event of result.events) {
    if (event.type === "telemetry" && event.protocol === "gps") {
      event.batch.source = origin;
    }
  }
  for (const event of result.events) {
    if (event.type === "telemetry" && event.protocol === "adsb") {
      event.batch.source = origin;
    }
  }
  for (const event of result.events) {
    if (event.type === "same") {
      event.batch.source = origin;
      if (input.referenceTime) {
        event.batch.referenceTime = input.referenceTime;
      }
    }
  }
  const count = iq.byteLength / iqStride(input.format);
  const measurement =
    search && settings.acceleration !== "cpu" && input.format === "cu8"
      ? await search.pushAsync(
          iq,
          (searchFFT ??= transformTrial(settings.acceleration, "search"))
        )
      : search?.push(iq);
  samplesProcessed += count;
  let fft: Float32Array | undefined;
  if (spectrumEnabled && count > 0 && spectrumClock.due(start)) {
    fft = await display(iq);
  }
  let dcI = 0;
  let dcQ = 0;
  let power = 0;
  let clipped = 0;
  const min = input.format === "cu8" ? -127.5 / 128 : -1;
  const max = input.format === "cs16" ? 32767 / 32768 : -min;
  const view = new DataView(iq.buffer, iq.byteOffset, iq.byteLength);
  for (let n = 0; n < count * 2; n++) {
    const value = iqValue(view, n, input.format);
    if (!Number.isFinite(value)) {
      throw Error("IQ contains non-finite samples.");
    }
    power += value * value;
    if (result.gps) {
      if (n % 2) {
        dcQ += value;
      } else {
        dcI += value;
      }
    }
    if (value <= min || value >= max) {
      clipped++;
    }
  }
  const recording = recordingId
    ? {id: recordingId, data: result.data}
    : undefined;
  send(
    {
      type: "processed",
      acceleration: drainReports(),
      gps: result.gps && {
        ...result.gps,
        captureStartMs: performance.timeOrigin + start,
        dcI: dcI / count,
        dcQ: dcQ / count
      },
      recording,
      spectrum: fft,
      search: measurement,
      events: result.events,
      rms: count ? 10 * Math.log10(power / count + 1e-12) : -120,
      clipping: count ? (clipped / (count * 2)) * 100 : 0,
      elapsed: performance.now() - start,
      samples: count,
      sampleRate: input.sampleRate,
      revision
    },
    [
      ...(recording ? [recording.data] : []),
      ...(fft ? [fft.buffer] : []),
      ...(measurement?.result
        ? [
            measurement.result.mean.buffer,
            measurement.result.peak.buffer,
            measurement.result.hits.buffer
          ]
        : []),
      ...decoderTransfers(result.events)
    ]
  );
};
self.onmessage = ({data}: MessageEvent<WorkerIn>) => {
  if (data.type === "close") {
    closed = true;
    displayFFT?.dispose();
    searchFFT?.dispose();
    host.dispose();
    self.close();
    return;
  }
  // Await the in-flight block before terminating its decoder. Configuration,
  // policy updates, the RF clock and recording commands remain ordered.
  loading = loading
    .then(async () => {
      switch (data.type) {
        case "search-measure":
          search =
            data.command && data.command.revision === revision
              ? new SearchSampler(
                  data.command,
                  settings.center,
                  input.sampleRate,
                  input.format
                )
              : undefined;
          break;
        case "init":
          plots = data.plots ?? defaultPlots;
          spectrumClock.reset(plots.spectrumFps);
          spectrumEnabled = data.spectrum ?? true;
          input = data.input ?? liveInput;
          policy = data.p25Policy ?? {defaultListen: true, rules: []};
          multiplexEnabled = data.multiplex ?? false;
          speechEnabled = data.speech ?? false;
          await configure(data.settings, data.revision, data.monitor);
          send({type: "ready"});
          break;
        case "meteor-bias":
          await host.request({type: "meteor-bias", command: data.command});
          break;
        case "wfm-multiplex":
          multiplexEnabled = data.enabled;
          await host.request({...data, options: plots.multiplex});
          break;
        case "plot-settings": {
          const before = plots;
          plots = data.plots;
          if (plots.spectrumFps !== before.spectrumFps) {
            spectrumClock.reset(plots.spectrumFps);
          }
          if (
            multiplexEnabled &&
            (plots.multiplex.fps !== before.multiplex.fps ||
              plots.multiplex.decayMs !== before.multiplex.decayMs)
          ) {
            await host.request({
              type: "wfm-multiplex",
              enabled: true,
              options: plots.multiplex
            });
          }
          break;
        }
        case "spectrum-visibility":
          spectrumEnabled = data.enabled;
          if (!spectrumEnabled) {
            displayFFT?.dispose();
            displayFFT = undefined;
          }
          spectrumClock.reset();
          break;
        case "wfm-stereo":
          settings = {...settings, stereo: data.enabled};
          await host.request({type: "wfm-stereo", enabled: data.enabled});
          break;
        case "speech-options":
          speechEnabled = data.enabled;
          await host.request(data);
          break;
        case "same-options":
          settings = {...settings, same: data.options};
          await host.request(data);
          break;
        case "wfm-rds":
          settings = {...settings, rds: data.enabled};
          await host.request({type: "wfm-rds", enabled: data.enabled});
          break;
        case "configure":
          input = {...input, gpsCache: data.gpsCache};
          void configure(data.settings, data.revision, data.monitor, true);
          break;
        case "recenter":
          validateSettings(data.settings);
          if (
            settings.decoder !== data.settings.decoder ||
            (settings.decoder !== "dmr" && settings.decoder !== "p25") ||
            (settings.decoder === "p25" &&
              settings.channel !== data.settings.channel) ||
            settings.sampleRate !== data.settings.sampleRate ||
            settings.bandwidth !== data.settings.bandwidth ||
            settings.gain !== data.settings.gain ||
            settings.ppm !== data.settings.ppm
          ) {
            throw Error(
              "Unsupported tuning change while following a trunked system."
            );
          }
          await host.request({type: "recenter", settings: data.settings});
          settings = data.settings;
          revision = data.revision;
          spectrumClock.reset();
          break;
        case "recording":
          recordingId = data.id;
          break;
        case "p25-policy":
          policy = data.policy;
          await host.request({type: "p25-policy", policy});
          revision = data.revision;
          break;
        case "nfm-hold":
          await host.request({type: "nfm-hold", holdId: data.id});
          revision = data.revision;
          break;
        case "iq":
          if (data.revision === revision) {
            await process(data.data);
          }
          break;
        case "test":
          if (data.revision === revision) {
            await process();
          }
          break;
      }
    })
    .catch((error) => {
      if (!closed) {
        send({
          type: "error",
          message: error instanceof Error ? error.message : String(error)
        });
      }
    });
};
