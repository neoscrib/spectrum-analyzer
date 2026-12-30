import type {PlotSettings} from "./plot-settings";
import type {GpsDiagnostics} from "./gps/diagnostics";
import type {SpeechAudio} from "./transcription/types";
import type {MeteorBiasCommand} from "./meteor/bias";
import type {ReplayOptions} from "./meteor/types";
import type {SameOptions} from "./same/model";
import type {IqSource} from "./meteor/iq";
import {
  defaultSource,
  type SourceOptions,
  type ReceiverInfo
} from "./sources/model";
import type {Settings} from "./model";
import type {Frame} from "./types";
import type {P25Policy} from "./p25/model";
import type {NfmMonitorConfig} from "./presets/model";
import type {SearchDwell} from "./find-frequency/model";
import type {RecordingSink, RecordingState} from "./recording/model";
import {RadioRuntime} from "./radio-runtime";
import {
  measureFrequency,
  update,
  recenterP25,
  recenterDmr
} from "./radio-tuning";
import {startRecording, stopRecording, clearRecording} from "./radio-output";
import {connect, test} from "./radio-input";
import {replay} from "./radio-replay";

export interface ReplayState {
  phase: "idle" | "playing" | "complete" | "stopped";
  name: string;
  bytes: number;
  total: number;
  seconds: number;
  sampleRate: number;
}

export class RadioSession {
  private readonly runtime = new RadioRuntime(this);
  /** Exclusive live-search dwell: normal retune/drain/revision rules apply.
   * Completion is driven by observed samples, never elapsed UI time. */
  measureFrequency(
    settings: Settings,
    usableRate: number,
    seconds: number,
    signal: AbortSignal,
    onSettled: () => void = () => {},
    reactionSeconds = 0
  ): Promise<SearchDwell> {
    return measureFrequency(
      this.runtime,
      settings,
      usableRate,
      seconds,
      signal,
      onSettled,
      reactionSeconds
    );
  }

  onReplay: (state: ReplayState) => void = () => {};

  onFrame: (frame: Frame, backlog: number) => void = () => {};

  onSpeech: (audio: SpeechAudio) => void = () => {};

  onSpeechEnd: (reason: string) => void = () => {};

  setSpeechEnabled(enabled: boolean): void {
    if (this.runtime.speechEnabled === enabled) {
      return;
    }
    this.runtime.speechEnabled = enabled;
    if (this.runtime.worker) {
      this.runtime.post({type: "speech-options", enabled});
    }
    if (!enabled) {
      this.onSpeechEnd("Transcription disabled");
    }
  }

  onError: (message: string) => void = () => {};

  onRecording: (state: RecordingState) => void = () => {};

  startRecording(
    sink: RecordingSink,
    seconds: number,
    onFinish?: (state: RecordingState) => void
  ): void {
    return startRecording(this.runtime, sink, seconds, onFinish);
  }

  stopRecording(reason = "Stopped by user"): Promise<void> {
    return stopRecording(this.runtime, reason);
  }

  clearRecording(): void {
    return clearRecording(this.runtime);
  }

  onReceiver: (info: ReceiverInfo) => void = () => {};

  get isRunning(): boolean {
    return this.runtime.running;
  }

  get gpsDiagnostics(): GpsDiagnostics | undefined {
    return this.runtime.gpsDiagnostics;
  }

  setMeteorBias(command: MeteorBiasCommand): void {
    if (this.runtime.settings?.decoder !== "meteor") {
      return;
    }
    if (command.action === "apply") {
      this.runtime.meteorAppliedBias = command.biasHz;
    }
    if (this.runtime.source !== "replay") {
      if (command.action === "apply") {
        this.runtime.settings = {
          ...this.runtime.settings,
          meteor: {
            ...this.runtime.settings.meteor,
            frequencyBiasHz: command.biasHz
          }
        };
      }
      if (command.action === "auto") {
        this.runtime.settings = {
          ...this.runtime.settings,
          meteor: {...this.runtime.settings.meteor, autoBias: command.enabled}
        };
      }
    }
    if (this.runtime.worker) {
      this.runtime.post({type: "meteor-bias", command});
    }
  }

  setPlotSettings(plots: PlotSettings): void {
    this.runtime.plots = plots;
    if (this.runtime.worker) {
      this.runtime.post({type: "plot-settings", plots});
    }
  }

  setWfmMultiplex(enabled: boolean): void {
    this.runtime.multiplexEnabled = enabled;
    if (this.runtime.worker) {
      this.runtime.post({type: "wfm-multiplex", enabled});
    }
  }

  setWfmStereo(enabled: boolean): void {
    if (this.runtime.settings?.decoder === "wfm") {
      this.runtime.settings = {...this.runtime.settings, stereo: enabled};
      if (this.runtime.worker) {
        this.runtime.post({type: "wfm-stereo", enabled});
      }
    }
  }

  setSameOptions(options: SameOptions): void {
    if (this.runtime.settings) {
      this.runtime.settings = {...this.runtime.settings, same: options};
    }
    if (this.runtime.worker) {
      this.runtime.post({type: "same-options", options});
    }
  }

  setWfmRds(enabled: boolean): void {
    if (this.runtime.settings?.decoder === "wfm") {
      this.runtime.settings = {...this.runtime.settings, rds: enabled};
      if (this.runtime.worker) {
        this.runtime.post({type: "wfm-rds", enabled});
      }
    }
  }

  setTestSpeed(speed: number): void {
    this.runtime.testSpeed = speed === 16 ? 16 : 1;
  }

  setSpectrumEnabled(enabled: boolean): void {
    if (this.runtime.spectrumEnabled === enabled) {
      return;
    }
    this.runtime.spectrumEnabled = enabled;
    if (this.runtime.worker) {
      this.runtime.post({type: "spectrum-visibility", enabled});
    }
  }

  setP25Policy(policy: P25Policy): void {
    this.runtime.p25Policy = policy;
    if (this.runtime.worker && this.runtime.settings?.decoder === "p25") {
      // Reject old-policy audio results but retain queued IQ/control state.
      this.runtime.post({
        type: "p25-policy",
        policy,
        revision: ++this.runtime.revision
      });
    }
  }

  setNfmHold(id: string | null): void {
    if (this.runtime.worker && this.runtime.settings?.decoder === "nfm") {
      this.runtime.post({
        type: "nfm-hold",
        id,
        revision: ++this.runtime.revision
      });
    }
  }

  connect(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null,
    options: SourceOptions = defaultSource
  ): Promise<Settings> {
    return connect(this.runtime, settings, monitor, options);
  }

  test(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null
  ): Promise<void> {
    return test(this.runtime, settings, monitor);
  }

  /** Sequential reads and one transferable buffer in flight: no whole-file allocation. */
  replay(
    file: File,
    source: IqSource,
    settings: Settings,
    options: ReplayOptions
  ): Promise<void> {
    return replay(this.runtime, file, source, settings, options);
  }

  update(
    settings: Settings,
    monitor: NfmMonitorConfig | null = null
  ): Promise<void> {
    return update(this.runtime, settings, monitor);
  }

  recenterP25(center: number): Promise<void> {
    return recenterP25(this.runtime, center);
  }

  recenterDmr(center: number, channel: number): Promise<void> {
    return recenterDmr(this.runtime, center, channel);
  }

  stop(reason = "Receiver stopped"): Promise<void> {
    if (this.runtime.stopping) {
      return this.runtime.stopping;
    }
    this.runtime.gpsDiagnostics?.stop(
      reason,
      this.runtime.queue.length + Number(this.runtime.busy)
    );
    this.onSpeechEnd(reason);
    this.runtime.searchMeasurement?.reject(Error(reason));
    const recording = this.stopRecording(reason);
    this.runtime.running = false;
    clearTimeout(this.runtime.timer);
    this.runtime.resumeTest?.();
    this.runtime.resumeTest = undefined;
    if (this.runtime.replayState?.phase === "playing") {
      this.runtime.replayState = {
        ...this.runtime.replayState,
        phase: "stopped"
      };
      this.onReplay(this.runtime.replayState);
    }
    this.runtime.queue = [];
    this.runtime.busy = false;
    for (const command of this.runtime.commands.splice(0)) {
      command.reject(Error("Reception stopped."));
    }
    this.runtime.readyReject?.(Error("Reception stopped."));
    this.runtime.worker?.terminate();
    this.runtime.worker = undefined;
    const device = this.runtime.device;
    this.runtime.device = undefined;
    const loop = this.runtime.loop;
    this.runtime.loop = undefined;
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
    this.runtime.stopping = cleanup;
    void cleanup.finally(() => {
      if (this.runtime.stopping === cleanup) {
        this.runtime.stopping = undefined;
      }
    });
    return cleanup;
  }
}

export {usbError} from "./radio-runtime";
