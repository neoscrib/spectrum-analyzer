import {liveGpsCache} from "./gps/cache";
import {defaultPlots} from "./plot-settings";
import {GpsDiagnostics, stamp, type ReadTiming} from "./gps/diagnostics";
import {liveInput, type DecoderInput} from "./meteor/model";
import type {RadioSource} from "./sources/model";
import {SAMPLE_RATE, type Settings} from "./model";
import type {WorkerIn} from "./types";
import type {P25Policy} from "./p25/model";
import type {NfmMonitorConfig} from "./presets/model";
import type {SearchDwell} from "./find-frequency/model";
import type {CaptureRecorder} from "./recording/recorder";
import type {AudioTimeline} from "./recording/wav";
import type {RadioSession, ReplayState} from "./radio";

export const usbError = (error: unknown): string => {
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
};

type Command = {
  recenter?: boolean;
  settings: Settings;
  monitor: NfmMonitorConfig | null;
  resolve: () => void;
  reject: (e: Error) => void;
};

/** Internal state shared by the input, worker and output paths of a single session. */
export class RadioRuntime {
  readonly session: RadioSession;
  constructor(session: RadioSession) {
    this.session = session;
  }
  searchId = 0;
  searchMeasurement:
    | {
        id: number;
        settled: boolean;
        onSettled: () => void;
        resolve: (d: SearchDwell) => void;
        reject: (e: Error) => void;
      }
    | undefined;
  replayState?: ReplayState;
  speechEnabled = false;
  speechEpoch = "";
  speechGeneration = 0;
  speechInput: DecoderInput = liveInput;
  speechReference: number | undefined;
  recorder: CaptureRecorder | undefined;
  audioCapture: AudioTimeline | undefined;
  recordingId = 0;
  recentering = false;
  device: RadioSource | undefined;
  worker: Worker | undefined;
  running = false;
  source: "live" | "test" | "replay" = "live";
  settings?: Settings;
  revision = 0;
  busy = false;
  queue: ArrayBuffer[] = [];
  gpsDiagnostics?: GpsDiagnostics | undefined;
  timings = new WeakMap<ArrayBuffer, ReadTiming>();
  currentRead: ReadTiming | undefined;
  dispatched: number | undefined;
  rtl = false;
  gpsCache(settings: Settings): ReturnType<typeof liveGpsCache> {
    if (settings.decoder === "gps") {
      return liveGpsCache(this.speechInput, !!this.device, settings.gps.signal);
    }
  }
  resetGps(s: Settings, revision: number, reason: string): void {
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
  commands: Command[] = [];
  loop: Promise<void> | undefined;
  timer?: ReturnType<typeof setTimeout>;
  resumeTest: (() => void) | undefined;
  testSpeed = 1;
  meteorAppliedBias: number | undefined;
  plots = defaultPlots;
  multiplexEnabled = false;
  readyReject: ((error: Error) => void) | undefined;
  stopping: Promise<void> | undefined;
  p25Policy: P25Policy = {defaultListen: true, rules: []};
  spectrumEnabled = true;
  post(message: WorkerIn, transfer: Transferable[] = []): void {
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
  enqueue(data: ArrayBuffer): void {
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
  pump(): void {
    if (this.busy || !this.queue.length || !this.worker) {
      return;
    }
    const data = this.queue.shift()!;
    this.busy = true;
    this.post({type: "iq", data, revision: this.revision}, [data]);
  }
  fail(message: string): void {
    void this.session.stop(message);
    this.session.onError(message);
  }
}
