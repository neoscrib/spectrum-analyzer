import {liveGpsCache, persistGpsCache} from "./gps/cache";
import {defaultPlots, type PlotSettings} from "./plot-settings";
import {GpsDiagnostics, stamp, type ReadTiming} from "./gps/diagnostics";
import {iqStride} from "./meteor/input";
import type {SpeechAudio} from "./transcription/types";
import {generatedReceiver} from "./sources/provenance";
import type {MeteorBiasCommand} from "./meteor/bias";
import {liveInput, type DecoderInput} from "./meteor/model";
import type {ReplayOptions} from "./meteor/types";
import type {SameOptions} from "./same/model";
import {replayRange} from "./meteor/replay";
import type {IqSource} from "./meteor/iq";
import {openSource} from "./sources";
import {
  defaultSource,
  validateSourceDecoder,
  type RadioSource,
  type SourceOptions,
  type ReceiverInfo
} from "./sources/model";
import {SAMPLE_RATE, validateSettings, type Settings} from "./model";
import type {Frame, WorkerIn, WorkerOut} from "./types";
import type {P25Policy} from "./p25/model";
import type {NfmMonitorConfig} from "./presets/model";
import {decoders} from "./decoders";
import type {SearchDwell} from "./find-frequency/model";

import {CaptureRecorder} from "./recording/recorder";
import {AudioTimeline} from "./recording/wav";
import {opusSink} from "./recording/opus";
import {
  idleRecording,
  type RecordingSink,
  type RecordingState
} from "./recording/model";
export function usbError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/No device selected|cancelled|canceled/i.test(message)) {
    return "Connection canceled. Click Connect to choose a receiver.";
  }
  if (/claim|access denied|busy|interface|Could not connect/i.test(message)) {
    return "USB interface unavailable. Close other SDR apps. If Linux’s TV driver owns the dongle, run bash scripts/prepare-usb.sh, then reconnect.";
  }
  if (/not found|disconnect|transfer/i.test(message)) {
    return (
      "Reception stopped. Check the receiver connection and reconnect. " +
      message
    );
  }
  return message;
}

type Command = {
  recenter?: boolean;
  settings: Settings;
  monitor: NfmMonitorConfig | null;
  resolve: () => void;
  reject: (e: Error) => void;
};
export interface ReplayState {
  phase: "idle" | "playing" | "complete" | "stopped";
  name: string;
  bytes: number;
  total: number;
  seconds: number;
  sampleRate: number;
}
export class RadioSession {
  private searchId = 0;
  private searchMeasurement?: {
    id: number;
    settled: boolean;
    onSettled: () => void;
    resolve: (d: SearchDwell) => void;
    reject: (e: Error) => void;
  };
  /** Exclusive live-search dwell: normal retune/drain/revision rules apply.
   * Completion is driven by observed samples, never elapsed UI time. */
  async measureFrequency(
    settings: Settings,
    usableRate: number,
    seconds: number,
    signal: AbortSignal,
    onSettled: () => void = () => {},
    reactionSeconds = 0
  ): Promise<SearchDwell> {
    if (this.source !== "live" || !this.running) {
      throw Error("Connect a receiver before finding a frequency.");
    }
    if (this.searchMeasurement) {
      throw Error("A search measurement is already running.");
    }
    signal.throwIfAborted();
    await this.update({...settings, decoder: "none"});
    signal.throwIfAborted();
    const id = ++this.searchId;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () =>
      this.searchMeasurement?.id === id &&
      this.searchMeasurement.reject(Error("Search canceled."));
    try {
      return await new Promise<SearchDwell>((resolve, reject) => {
        this.searchMeasurement = {
          id,
          settled: false,
          onSettled,
          resolve,
          reject
        };
        signal.addEventListener("abort", abort, {once: true});
        timer = setTimeout(
          () =>
            reject(
              Error(
                "Not enough receiver samples arrived to complete this measurement. Reconnect and try again."
              )
            ),
          (seconds + reactionSeconds + 12) * 1000
        );
        this.post({
          type: "search-measure",
          command: {
            id,
            revision: this.revision,
            usableRate,
            seconds,
            reactionSeconds
          }
        });
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      this.searchMeasurement = undefined;
      this.post({type: "search-measure", command: null});
    }
  }
  onReplay: (state: ReplayState) => void = () => {};
  private replayState?: ReplayState;
  onFrame: (frame: Frame, backlog: number) => void = () => {};
  onSpeech: (audio: SpeechAudio) => void = () => {};
  onSpeechEnd: (reason: string) => void = () => {};
  private speechEnabled = false;
  private speechEpoch = "";
  private speechGeneration = 0;
  private speechInput: DecoderInput = liveInput;
  private speechReference?: number;
  setSpeechEnabled(enabled: boolean) {
    if (this.speechEnabled === enabled) {
      return;
    }
    this.speechEnabled = enabled;
    if (this.worker) {
      this.post({type: "speech-options", enabled});
    }
    if (!enabled) {
      this.onSpeechEnd("Transcription disabled");
    }
  }
  private speechFrame(frame: Frame) {
    if (!this.speechEnabled || !this.settings) {
      return;
    }
    const s = this.settings;
    for (const event of frame.events) {
      if (
        event.type !== "speech-audio" &&
        !(event.type === "audio" && ["am", "wfm", "wwv"].includes(s.decoder))
      ) {
        continue;
      }
      const packet =
        event.type === "speech-audio"
          ? event
          : {
              samples: event.samples.slice(),
              sampleRate: event.sampleRate,
              channels: event.channels,
              startSeconds: event.firstSample / this.speechInput.sampleRate,
              streamId: s.decoder,
              receiver: {
                id: s.decoder,
                label: s.decoder.toUpperCase(),
                frequencyHz: s.channel,
                modulation: s.decoder.toUpperCase(),
                source: "live" as const,
                bandwidthHz: s.bandwidth
              }
            };
      this.speechReference ??= Date.now() - packet.startSeconds * 1000;
      const inputSource = () => {
        if (this.source === "replay") {
          return "replay";
        }
        if (
          this.source === "test" ||
          generatedReceiver(this.speechInput.metadata)
        ) {
          return "test";
        }
        return "live";
      };
      const recordingStatus = () => {
        if (this.recorder?.state.phase === "recording") {
          return this.recorder.state.info?.filename;
        }
        if (this.replayState?.phase === "playing") {
          return this.replayState.name;
        }
        return undefined;
      };
      this.onSpeech({
        ...packet,
        epoch: this.speechEpoch,
        referenceMs: this.speechReference,
        receiver: {
          ...packet.receiver,
          source: inputSource(),
          recordingFilename: recordingStatus()
        }
      });
    }
  }
  onError: (message: string) => void = () => {};
  onRecording: (state: RecordingState) => void = () => {};
  private recorder?: CaptureRecorder;
  private audioCapture?: AudioTimeline;
  private recordingId = 0;
  private recentering = false;
  startRecording(
    sink: RecordingSink,
    seconds: number,
    onFinish?: (state: RecordingState) => void
  ) {
    if (
      !this.running ||
      !this.settings ||
      this.commands.length ||
      this.recentering
    ) {
      throw Error("Start a source and finish tuning before recording.");
    }
    if (
      this.recorder &&
      ["recording", "saving"].includes(this.recorder.state.phase)
    ) {
      throw Error("Finish the current recording first.");
    }
    if (this.source === "replay") {
      throw Error(
        "Replay reads the original IQ file; stop replay before recording a source."
      );
    }
    const opus = sink.filename.endsWith(".opus");
    const audio = opus || sink.filename.endsWith(".wav");
    if (
      audio &&
      !decoders
        .find((d) => d.id === this.settings?.decoder)
        ?.outputs.includes("audio")
    ) {
      throw Error("Choose a decoder with audio output.");
    }
    const recorder = new CaptureRecorder(
      opus ? opusSink(sink) : sink,
      {
        ...(audio ? {audio, opus} : {}),
        filename: sink.filename,
        source: this.source,
        receiver:
          this.source === "live"
            ? structuredClone(this.device?.info)
            : undefined,
        settings:
          this.settings.decoder === "meteor" &&
          this.meteorAppliedBias !== undefined
            ? {
                ...this.settings,
                meteor: {
                  ...this.settings.meteor,
                  frequencyBiasHz: this.meteorAppliedBias
                }
              }
            : this.settings,
        startedAt: new Date().toISOString()
      },
      seconds,
      (state) => {
        if (this.recorder !== recorder) {
          return;
        }
        if (state.phase !== "recording") {
          this.post({type: "recording", id: 0});
        }
        this.onRecording(state);
        if (state.phase === "complete" || state.phase === "error") {
          this.audioCapture = undefined;
          onFinish?.(state);
        }
      }
    );
    this.recorder = recorder;
    if (audio) {
      this.audioCapture = new AudioTimeline(
        this.settings.sampleRate,
        ["p25", "dmr"].includes(this.settings.decoder),
        seconds,
        (bytes) => recorder.push(bytes)
      );
    }
    this.onRecording({
      ...recorder.state,
      info: structuredClone(recorder.state.info)
    });
    this.recordingId++;
    if (!audio) {
      this.post({type: "recording", id: this.recordingId});
    }
  }
  async stopRecording(reason = "Stopped by user") {
    const recorder = this.recorder;
    if (!recorder || ["complete", "error"].includes(recorder.state.phase)) {
      return;
    }
    this.post({type: "recording", id: 0});
    this.audioCapture?.flush();
    await recorder.finish(reason);
  }
  clearRecording() {
    if (
      this.recorder &&
      ["recording", "saving"].includes(this.recorder.state.phase)
    ) {
      return;
    }
    this.recorder = undefined;
    this.onRecording({...idleRecording});
  }
  private device?: RadioSource;
  onReceiver: (info: ReceiverInfo) => void = () => {};
  private worker?: Worker;
  private running = false;
  get isRunning() {
    return this.running;
  }
  private source: "live" | "test" | "replay" = "live";
  private settings?: Settings;
  private revision = 0;
  private busy = false;
  private queue: ArrayBuffer[] = [];
  gpsDiagnostics?: GpsDiagnostics;
  private timings = new WeakMap<ArrayBuffer, ReadTiming>();
  private currentRead?: ReadTiming;
  private dispatched?: number;
  private rtl = false;
  private gpsCache(settings: Settings) {
    if (settings.decoder === "gps") {
      return liveGpsCache(this.speechInput, !!this.device, settings.gps.signal);
    }
  }
  private resetGps(s: Settings, revision: number, reason: string) {
    const previous = this.gpsDiagnostics;
    previous?.stop(reason, this.queue.length);
    this.currentRead = undefined;
    this.dispatched = undefined;
    this.gpsDiagnostics = undefined;
    if (s.decoder !== "gps") {
      return;
    }
    const input = this.speechInput;
    const receiverName = () => {
      if (input.replay) {
        return "replay";
      }
      if (this.device) {
        return "live";
      }
      return "test";
    };
    this.gpsDiagnostics = new GpsDiagnostics({
      revision,
      reason,
      source: receiverName(),
      transport: this.device?.info.transport,
      sampleRate: input.sampleRate,
      format: input.format,
      center: s.center,
      ...(this.device ? {gain: s.gain, ppm: s.ppm} : {}),
      options: s.gps
    });
    if (previous) {
      this.gpsDiagnostics.intervalMs = previous.intervalMs;
    }
  }
  private commands: Command[] = [];
  private loop?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private resumeTest?: () => void;
  private testSpeed = 1;
  private meteorAppliedBias: number | undefined;
  setMeteorBias(command: MeteorBiasCommand) {
    if (this.settings?.decoder !== "meteor") {
      return;
    }
    if (command.action === "apply") {
      this.meteorAppliedBias = command.biasHz;
    }
    if (this.source !== "replay") {
      if (command.action === "apply") {
        this.settings = {
          ...this.settings,
          meteor: {...this.settings.meteor, frequencyBiasHz: command.biasHz}
        };
      }
      if (command.action === "auto") {
        this.settings = {
          ...this.settings,
          meteor: {...this.settings.meteor, autoBias: command.enabled}
        };
      }
    }
    if (this.worker) {
      this.post({type: "meteor-bias", command});
    }
  }
  private plots = defaultPlots;
  setPlotSettings(plots: PlotSettings) {
    this.plots = plots;
    if (this.worker) {
      this.post({type: "plot-settings", plots});
    }
  }
  private multiplexEnabled = false;
  setWfmMultiplex(enabled: boolean) {
    this.multiplexEnabled = enabled;
    if (this.worker) {
      this.post({type: "wfm-multiplex", enabled});
    }
  }
  setWfmStereo(enabled: boolean) {
    if (this.settings?.decoder === "wfm") {
      this.settings = {...this.settings, stereo: enabled};
      if (this.worker) {
        this.post({type: "wfm-stereo", enabled});
      }
    }
  }
  setSameOptions(options: SameOptions) {
    if (this.settings) {
      this.settings = {...this.settings, same: options};
    }
    if (this.worker) {
      this.post({type: "same-options", options});
    }
  }
  setWfmRds(enabled: boolean) {
    if (this.settings?.decoder === "wfm") {
      this.settings = {...this.settings, rds: enabled};
      if (this.worker) {
        this.post({type: "wfm-rds", enabled});
      }
    }
  }
  setTestSpeed(speed: number) {
    this.testSpeed = speed === 16 ? 16 : 1;
  }
  private readyReject?: (error: Error) => void;
  private stopping?: Promise<void>;
  private p25Policy: P25Policy = {defaultListen: true, rules: []};
  private spectrumEnabled = true;
  setSpectrumEnabled(enabled: boolean) {
    if (this.spectrumEnabled === enabled) {
      return;
    }
    this.spectrumEnabled = enabled;
    if (this.worker) {
      this.post({type: "spectrum-visibility", enabled});
    }
  }
  setP25Policy(policy: P25Policy) {
    this.p25Policy = policy;
    if (this.worker && this.settings?.decoder === "p25") {
      // Reject old-policy audio results but retain queued IQ/control state.
      this.post({type: "p25-policy", policy, revision: ++this.revision});
    }
  }

  setNfmHold(id: string | null) {
    if (this.worker && this.settings?.decoder === "nfm") {
      this.post({type: "nfm-hold", id, revision: ++this.revision});
    }
  }
  private async init(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null,
    input: DecoderInput = liveInput
  ) {
    this.onSpeechEnd("Input changed");
    this.speechEpoch = String(++this.speechGeneration);
    this.speechInput = input;
    const reference = Date.parse(input.referenceTime ?? "");
    this.speechReference = Number.isFinite(reference) ? reference : undefined;
    this.settings = settings;
    this.meteorAppliedBias = undefined;
    this.worker = new Worker(
      new URL("./dsp/capture.worker.ts", import.meta.url),
      {type: "module"}
    );
    this.resetGps(settings, this.revision + 1, "Receiver initialized");
    const worker = this.worker;
    const ready = new Promise<void>((resolve, reject) => {
      this.readyReject = reject;
      worker.onerror = (e) => {
        const message = e.message || "The DSP worker failed.";
        reject(Error(message));
        this.fail(message);
      };
      worker.onmessage = ({data}: MessageEvent<WorkerOut>) => {
        if (this.worker !== worker) {
          return;
        }
        if (data.type === "ready") {
          resolve();
          return;
        }
        if (data.type === "error") {
          reject(Error(data.message));
          this.fail(data.message);
          return;
        }
        this.busy = false;
        if (
          data.search &&
          data.revision === this.revision &&
          data.search.id === this.searchMeasurement?.id
        ) {
          const measurement = this.searchMeasurement!;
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
            this.meteorAppliedBias = event.status.bias.appliedHz;
          }
        }
        if (data.recording?.id === this.recordingId) {
          this.recorder?.push(data.recording.data);
        }
        if (data.revision === this.revision) {
          if (this.gpsDiagnostics && data.samples) {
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
              this.gpsDiagnostics.record(
                data.gps,
                data.samples,
                data.rms,
                data.clipping,
                data.elapsed,
                this.queue.length,
                this.dispatched,
                this.currentRead,
                telemetry?.type === "telemetry" && telemetry.protocol === "gps"
                  ? telemetry.batch
                  : undefined
              );
            } else {
              this.gpsDiagnostics.skipped(data.samples);
            }
          }
          if (this.recorder?.state.phase === "recording") {
            this.audioCapture?.push(data);
          }
          this.speechFrame(data);
          this.onFrame(data, this.queue.length);
        }
        this.pump();
        const resume = this.resumeTest;
        this.resumeTest = undefined;
        resume?.();
      };
    });
    const timeout = setTimeout(
      () =>
        this.readyReject?.(
          Error("WASM initialization timed out. Reload the page and try again.")
        ),
      12000
    );
    this.post({
      type: "init",
      plots: this.plots,
      settings,
      revision: ++this.revision,
      p25Policy: this.p25Policy,
      spectrum: this.spectrumEnabled,
      multiplex: this.multiplexEnabled,
      speech: this.speechEnabled,
      input: {
        ...input,
        // Distinguish separate connections even for identical receiver models.
        receiverId:
          input.receiverId ??
          (this.device
            ? this.device.info.name +
              "-" +
              crypto.getRandomValues(new Uint32Array(2)).join("-")
            : undefined),
        gpsCache: this.gpsCache(settings)
      },
      monitor
    });
    try {
      await ready;
    } finally {
      clearTimeout(timeout);
      this.readyReject = undefined;
    }
  }
  private post(message: WorkerIn, transfer: Transferable[] = []) {
    if (
      this.gpsDiagnostics &&
      (message.type === "iq" || message.type === "test")
    ) {
      this.dispatched = stamp();
      this.currentRead =
        message.type === "iq" ? this.timings.get(message.data) : undefined;
    }
    this.worker?.postMessage(message, transfer);
  }

  async connect(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null,
    options: SourceOptions = defaultSource
  ): Promise<Settings> {
    validateSettings(settings);
    if (this.running || this.worker || this.device || this.stopping) {
      throw Error("Stop the current source before connecting.");
    }
    if (!globalThis.isSecureContext) {
      throw Error(
        "WebUSB requires localhost or HTTPS. Open Spectrum on a secure origin in Chrome or Edge."
      );
    }
    if (["rtl", "hackrf"].includes(options.kind) && !navigator.usb) {
      throw Error(
        "WebUSB is unavailable. Use Chrome or Edge, or connect through the SoapySDR bridge."
      );
    }
    // Keep the chooser in the original user gesture, before initializing WASM/audio.
    const manifest = decoders.find((d) => d.id === settings.decoder);
    const opening =
      options.kind === "spyserver"
        ? openSource(options, settings.sampleRate, {
            bandwidthHz:
              settings.decoder === "none"
                ? 0
                : settings.bandwidth +
                  2 * Math.abs(settings.channel - settings.center),
            minSampleRate: manifest?.requirements.minSampleRate ?? 0
          })
        : openSource(options, settings.sampleRate);
    try {
      this.rtl = options.kind === "rtl";
      this.device = await opening;
      const device = this.device;
      device.onInfo = (info) => {
        if (this.device === device) {
          this.onReceiver(info);
        }
      };
      this.onReceiver(this.device.info);
      const caps = this.device.info;
      const gain = Math.max(
        caps.gain.min,
        Math.min(caps.gain.max, settings.gain ?? caps.gain.min)
      );
      const steppedGain =
        caps.gain.min +
        Math.round((gain - caps.gain.min) / caps.gain.step) * caps.gain.step;
      settings = {
        ...settings,
        gain:
          settings.gain === null && caps.gain.auto
            ? null
            : Number(
                Math.max(
                  caps.gain.min,
                  Math.min(caps.gain.max, steppedGain)
                ).toFixed(6)
              ),
        ppm: caps.ppm ? settings.ppm : 0
      };
      validateSourceDecoder(settings, this.device.info);
      await this.init(settings, monitor, {
        ...liveInput,
        format: this.device.info.format,
        sampleRate: this.device.info.sampleRate,
        metadata: {
          receiver: this.device.info,
          gain: settings.gain,
          ppm: settings.ppm
        }
      });
      await this.device.configure(settings);
      this.onReceiver(this.device.info);
      validateSourceDecoder(settings, this.device.info);
      this.running = true;
      this.source = "live";
      this.loop = this.readLoop(this.device);
      return settings;
    } catch (error) {
      await this.stop();
      throw Error(usbError(error));
    }
  }
  async test(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null
  ): Promise<void> {
    validateSettings(settings);
    if (this.running || this.worker || this.stopping) {
      throw Error("Stop the current source first.");
    }
    try {
      await this.init(settings, monitor);
      this.source = "test";
      this.running = true;
      let target = performance.now();
      const tick = () => {
        if (!this.running) {
          return;
        }
        if (this.busy) {
          // Resume as soon as the in-flight block returns. Skipping this tick
          // would lose an entire block's wall-clock time and starve playback.
          this.resumeTest = tick;
          return;
        }
        this.busy = true;
        this.post({type: "test", revision: this.revision});
        target += ((65536 / SAMPLE_RATE) * 1000) / this.testSpeed;
        // Slow down rather than accumulate an unbounded synthetic sample queue.
        if (target < performance.now() - 100) {
          target = performance.now();
        }
        this.timer = setTimeout(tick, Math.max(0, target - performance.now()));
      };
      tick();
    } catch (error) {
      await this.stop();
      throw error;
    }
  }
  /** Sequential reads and one transferable buffer in flight: no whole-file allocation. */
  async replay(
    file: File,
    source: IqSource,
    settings: Settings,
    options: ReplayOptions
  ): Promise<void> {
    validateSettings(settings);
    if (this.running || this.worker || this.device || this.stopping) {
      throw Error("Stop the current source before replaying IQ.");
    }
    if (
      settings.decoder !== "meteor" &&
      ![
        "none",
        "am",
        "nfm",
        "wfm",
        "adsb",
        "gps",
        "goes",
        "dmr",
        "ais"
      ].includes(settings.decoder)
    ) {
      throw Error(
        "Select Spectrum only, Meteor-M, AM, NFM, WFM, ADS-B, GPS, GOES, DMR or AIS for IQ replay."
      );
    }
    if (
      settings.decoder !== "meteor" &&
      settings.decoder !== "none" &&
      settings.decoder !== "gps" &&
      settings.decoder !== "ais" &&
      settings.decoder !== "goes" &&
      (source.format !== "cu8" || source.sampleRate !== SAMPLE_RATE)
    ) {
      throw Error("This decoder's IQ replay requires CU8 at 2.4 MSPS.");
    }
    const range = replayRange(source, options);
    try {
      await this.init(settings, null, {
        format: source.format,
        sampleRate: source.sampleRate,
        replay: options,
        referenceTime: source.referenceTime,
        metadata: source.metadata
      });
      this.source = "replay";
      this.running = true;
      this.replayState = {
        phase: "playing",
        name: file.name,
        bytes: 0,
        total: range.length,
        seconds: 0,
        sampleRate: source.sampleRate
      };
      this.onReplay(this.replayState);
      this.loop = this.replayLoop(file, range, options.fast ?? false);
    } catch (error) {
      await this.stop();
      throw error;
    }
  }
  private async replayLoop(
    file: File,
    range: {offset: number; length: number; stride: number},
    fast = false
  ) {
    let lastProgress = performance.now();
    let deadline = performance.now();
    try {
      for (
        let at = 0;
        at < range.length && this.running;
        at += 65536 * range.stride
      ) {
        const end = Math.min(range.length, at + 65536 * range.stride);
        const data = await file
          .slice(range.offset + at, range.offset + end)
          .arrayBuffer();
        if (!this.running) {
          break;
        }
        await this.replayBlock(data);
        if (
          this.settings?.decoder !== "meteor" &&
          !(
            fast &&
            (this.settings?.decoder === "dmr" ||
              this.settings?.decoder === "ais" ||
              this.settings?.decoder === "goes" ||
              this.settings?.decoder === "gps")
          )
        ) {
          deadline +=
            ((end - at) / range.stride / this.replayState!.sampleRate) * 1000;
          const wait = deadline - performance.now();
          if (wait > 0) {
            await new Promise((resolve) => setTimeout(resolve, wait));
          }
        }
        if (!this.running) {
          break;
        }
        this.replayState = {
          ...this.replayState!,
          bytes: end,
          seconds: end / range.stride / this.replayState!.sampleRate
        };
        if (performance.now() - lastProgress >= 180) {
          this.onReplay(this.replayState);
          lastProgress = performance.now();
        }
      }
      if (this.running) {
        await this.replayBlock(new ArrayBuffer(0)); // Publish the last image tail and statistics.
        if (!this.running) {
          return;
        }
        this.running = false;
        this.gpsDiagnostics?.stop("Replay complete");
        this.onSpeechEnd("Replay complete");
        this.worker?.terminate();
        this.worker = undefined;
        this.replayState = {...this.replayState!, phase: "complete"};
        this.onReplay(this.replayState);
      }
    } catch (error) {
      if (this.running) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    }
  }
  private replayBlock(data: ArrayBuffer) {
    return new Promise<void>((resolve) => {
      this.resumeTest = resolve;
      this.busy = true;
      this.post({type: "iq", data, revision: this.revision}, [data]);
    });
  }
  private async readLoop(device: RadioSource) {
    // Keep transfers queued continuously, as in Fieldglass. Waiting for pairs
    // creates a refill barrier even when the first buffer is already available.
    type ReadResult = {data: ArrayBuffer} | {error: unknown};
    let sequence = 0;
    let outstanding = 0;
    let lastCompletion: number | undefined;
    const read = (): Promise<ReadResult> => {
      const gps = this.gpsDiagnostics;
      const submittedMs = gps ? stamp() : 0;
      const id = ++sequence;
      const depth = ++outstanding;
      return device.readSamples(65536).then(
        ({data}) => {
          outstanding--;
          if (gps) {
            const completedMs = stamp();
            this.timings.set(data, {
              sequence: id,
              submittedMs,
              completedMs,
              latencyMs: completedMs - submittedMs,
              requestedBytes: 65536 * iqStride(device.info.format),
              actualBytes: data.byteLength,
              interCompletionMs:
                lastCompletion === undefined
                  ? undefined
                  : completedMs - lastCompletion,
              outstandingAfterSubmit: depth,
              outstandingAtCompletion: outstanding,
              hidden: globalThis.document?.hidden ?? false
            });
            lastCompletion = completedMs;
          }
          return {data};
        },
        (error) => {
          outstanding--;
          gps?.note(
            `Read ${id} failed after ${(stamp() - submittedMs).toFixed(2)} ms: ${String(error)}`
          );
          return {error};
        }
      );
    };
    // At 2.4 MSPS one read lasts 27.3 ms. Keep the RTL endpoint supplied
    // through ~191 ms of callback jitter for GPS tracking and P25 voice.
    // These are pending USB requests, independent of the DSP backlog limit.
    const prime = () => {
      lastCompletion = undefined;
      const decoder = this.settings?.decoder;
      const depth =
        this.rtl && (decoder === "gps" || decoder === "p25") ? 8 : 2;
      return Array.from({length: depth}, read);
    };
    let pending = prime();
    try {
      while (this.running) {
        const result = await pending.shift()!;
        if (!this.running) {
          break;
        }
        if ("error" in result) {
          throw result.error;
        }
        // Drain old-frequency reads before hardware writes. Configuration
        // resets the decoder and endpoint, so these old buffers are discarded.
        if (this.commands.length) {
          this.gpsDiagnostics?.stop(
            "Retune: draining old-frequency reads",
            pending.length + 1 + this.queue.length
          );
          const drained = await Promise.all(pending);
          pending = [];
          for (const old of drained) {
            if ("error" in old) {
              throw old.error;
            }
          }
        }
        while (this.commands.length && this.running) {
          const command = this.commands.shift()!;
          try {
            const s = command.settings;
            validateSourceDecoder(s, device.info);
            await device.configure(s);
            validateSourceDecoder(s, device.info);
            this.onReceiver(device.info);
            this.configure(s, command.monitor, command.recenter);
            command.resolve();
          } catch (e) {
            command.reject(e instanceof Error ? e : Error(String(e)));
            throw e;
          }
        }
        if (!this.running) {
          break;
        }
        if (!pending.length) {
          pending = prime();
        } else {
          // Refill before dispatching IQ/DSP work. Results remain in request
          // order even if promise callbacks finish out of order.
          pending.push(read());
          this.enqueue(result.data);
        }
      }
    } catch (e) {
      await Promise.all(pending);
      pending = [];
      if (this.running) {
        this.fail(usbError(e));
      }
    } finally {
      // stop() waits for readLoop before closing the device.
      await Promise.all(pending);
    }
  }
  private configure(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null,
    recenter = false
  ) {
    this.onSpeechEnd("Receiver retuned");
    this.speechEpoch = String(++this.speechGeneration);
    if (!recenter) {
      this.speechReference = undefined;
    }
    this.resetGps(
      settings,
      this.revision + 1,
      `Configuration changed from ${this.settings?.center} Hz, gain ${this.settings?.gain ?? "auto"}, ${this.settings?.ppm} ppm`
    );
    this.queue = [];
    this.meteorAppliedBias = undefined;
    this.settings = settings;
    const revision = ++this.revision;
    this.post(
      recenter
        ? {type: "recenter", settings, revision}
        : {
            type: "configure",
            settings,
            revision,
            monitor,
            gpsCache: this.gpsCache(settings)
          }
    );
  }
  async update(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null
  ): Promise<void> {
    validateSettings(settings);
    if (this.device) {
      validateSourceDecoder(settings, this.device.info);
    }
    if (!this.running) {
      throw Error("Start a source before adjusting it.");
    }
    if (this.source === "replay") {
      throw Error("Stop replay before changing receiver or decoder settings.");
    }
    await this.stopRecording("Receiver or decoder configuration changed");
    if (!this.running) {
      throw Error("Reception stopped.");
    }
    if (this.source === "test") {
      this.configure(settings, monitor);
      return;
    }
    return new Promise<void>((resolve, reject) =>
      this.commands.push({settings, monitor, resolve, reject})
    );
  }
  async recenterP25(center: number): Promise<void> {
    if (!this.running || this.settings?.decoder !== "p25") {
      throw Error("Start P25 Trunking reception before auto-centering.");
    }
    return this.recenterTrunk({...this.settings, center});
  }
  async recenterDmr(center: number, channel: number) {
    if (
      !this.running ||
      this.settings?.decoder !== "dmr" ||
      this.source !== "live"
    ) {
      throw Error("Start live DMR reception before following a repeater.");
    }
    const settings = {...this.settings, center, channel};
    if (this.device) {
      validateSourceDecoder(settings, this.device.info);
    }
    return this.recenterTrunk(settings);
  }
  private async recenterTrunk(settings: Settings) {
    if (
      this.recentering ||
      this.commands.length ||
      (this.recorder &&
        ["recording", "saving"].includes(this.recorder.state.phase))
    ) {
      throw Error(
        "Auto-centering pauses during recording and other receiver changes."
      );
    }
    validateSettings(settings);
    this.recentering = true;
    try {
      if (this.source === "test") {
        this.configure(settings, null, true);
        return;
      }
      await new Promise<void>((resolve, reject) =>
        this.commands.push({
          settings,
          monitor: null,
          recenter: true,
          resolve,
          reject
        })
      );
    } finally {
      this.recentering = false;
    }
  }
  private enqueue(data: ArrayBuffer) {
    const rate = this.settings?.sampleRate ?? SAMPLE_RATE;
    const limit = Math.min(128, Math.ceil((12 * rate) / SAMPLE_RATE));
    if (this.queue.length >= limit) {
      this.gpsDiagnostics?.stop(
        "Worker queue overflow",
        this.queue.length + 1,
        true
      );
      this.fail(
        `DSP could not keep up with ${rate / 1e6} MSPS. Reception stopped to avoid hidden sample gaps. Close busy tabs and reconnect.`
      );
      return;
    }
    if (!this.running) {
      return;
    }
    const timing = this.timings.get(data);
    if (timing) {
      timing.queueAtEnqueue = this.queue.length + 1;
    }
    this.queue.push(data);
    this.pump();
  }
  private pump() {
    if (this.busy || !this.queue.length || !this.worker) {
      return;
    }
    const data = this.queue.shift()!;
    this.busy = true;
    this.post({type: "iq", data, revision: this.revision}, [data]);
  }
  private fail(message: string) {
    void this.stop(message);
    this.onError(message);
  }
  stop(reason = "Receiver stopped"): Promise<void> {
    if (this.stopping) {
      return this.stopping;
    }
    this.gpsDiagnostics?.stop(reason, this.queue.length + Number(this.busy));
    this.onSpeechEnd(reason);
    this.searchMeasurement?.reject(Error(reason));
    const recording = this.stopRecording(reason);
    this.running = false;
    clearTimeout(this.timer);
    this.resumeTest?.();
    this.resumeTest = undefined;
    if (this.replayState?.phase === "playing") {
      this.replayState = {...this.replayState, phase: "stopped"};
      this.onReplay(this.replayState);
    }
    this.queue = [];
    this.busy = false;
    for (const command of this.commands.splice(0)) {
      command.reject(Error("Reception stopped."));
    }
    this.readyReject?.(Error("Reception stopped."));
    this.worker?.terminate();
    this.worker = undefined;
    const device = this.device;
    this.device = undefined;
    const loop = this.loop;
    this.loop = undefined;
    const cleanup = (async () => {
      await loop;
      if (device) {
        try {
          await device.close();
        } catch {
          /* An unplugged device may already be closed. */
        }
      }
      await recording;
    })();
    this.stopping = cleanup;
    void cleanup.finally(() => {
      if (this.stopping === cleanup) {
        this.stopping = undefined;
      }
    });
    return cleanup;
  }
}
