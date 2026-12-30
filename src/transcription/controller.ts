import {validateTranscription} from "./config";
import type {ModelStore} from "./model-store";
import {speechModel} from "./models";
import type {SegmentEvent} from "./segmenter";
import type {
  SpeechAudio,
  TranscriptionConfig,
  TranscriptionEvent,
  TranscriptionRequest,
  TranscriptionState
} from "./types";
import {
  terminal,
  type TranscriptionOptions,
  TranscriptSession
} from "./session";
import {receive, enqueue, drop, pump} from "./inference";

/** Public application service. Consumers subscribe to typed events without
 * knowing about React, Whisper, or either worker's protocol. */
export class TranscriptionController {
  private readonly session: TranscriptSession;
  private worker: Worker | undefined;
  private inputPackets = 0;
  private inputBytes = 0;
  constructor(options: TranscriptionOptions = {}) {
    this.session = new TranscriptSession(options);
    this.workerFactory =
      options.workerFactory ??
      (() =>
        new Worker(new URL("./audio.worker.ts", import.meta.url), {
          type: "module",
          name: "speech-preparation"
        }));
  }
  private workerFactory: () => Worker;
  async configure(config: TranscriptionConfig): Promise<void> {
    validateTranscription(config);
    speechModel(config.model);
    const reload =
      config.model !== this.session.config.model ||
      config.threads !== this.session.config.threads ||
      config.vad !== this.session.config.vad ||
      config.vadThreshold !== this.session.config.vadThreshold;
    const enabled = this.session.state.enabled;
    const startSaving = config.persist && !this.session.config.persist;
    if (reload && enabled) {
      await this.disable("model configuration changed");
    }
    this.session.config = structuredClone(config);
    try {
      localStorage.setItem("spectrum-transcription-v1", JSON.stringify(config));
    } catch {
      /* Preferences can remain session-only. */
    }
    this.worker?.postMessage({type: "configure", config: this.session.config});
    if (startSaving) {
      for (const row of this.session.state.rows) {
        if (terminal.has(row.status)) {
          this.session.save(row);
        }
      }
    }
    // Storage must not delay the enable toggle or occupy the radio's path.
    if (config.persist) {
      void this.session.restoreHistory();
    }
    if (reload && enabled) {
      await this.enable();
    }
    this.session.publish();
  }
  async enable(): Promise<void> {
    if (this.session.state.enabled) {
      return;
    }
    const generation = ++this.session.generation;
    this.session.abort = new AbortController();
    this.session.initialized = false;
    this.session.state = {
      ...this.session.state,
      enabled: true,
      phase: "loading",
      error: undefined,
      progress: 0,
      runtime: undefined
    };
    this.session.publish();
    this.session.emit({
      type: "model.loading",
      model: this.session.config.model
    });
    try {
      const runtime = await this.session.provider.initialize(
        this.session.config,
        this.session.abort.signal
      );
      if (generation !== this.session.generation) {
        return;
      }
      this.session.initialized = true;
      this.session.state.runtime = runtime;
      this.session.state.phase = "ready";
      this.worker = this.workerFactory();
      this.worker.onmessage = ({
        data
      }: MessageEvent<
        | SegmentEvent
        | {type: "ack"; bytes: number}
        | {type: "error"; error: string}
      >) => {
        if (generation !== this.session.generation) {
          return;
        }
        if (data.type === "ack") {
          this.inputPackets = Math.max(0, this.inputPackets - 1);
          this.inputBytes = Math.max(0, this.inputBytes - data.bytes);
        } else if (data.type === "error") {
          this.session.state.error = data.error;
          this.session.publish();
        } else {
          receive(this.session, data);
        }
      };
      this.worker.onerror = (e) => {
        void this.disable("Audio preparation failed");
        this.session.state.error = e.message;
        this.session.publish();
      };
      this.worker.postMessage({type: "configure", config: this.session.config});
      this.session.emit({
        type: "model.ready",
        model: this.session.config.model
      });
      this.session.publish();
      void pump(this.session);
    } catch (error) {
      if (generation !== this.session.generation) {
        return;
      }
      this.session.state.phase = "error";
      this.session.state.error =
        error instanceof Error ? error.message : String(error);
      this.session.emit({
        type: "model.error",
        model: this.session.config.model,
        reason: this.session.state.error
      });
      this.session.publish();
      await this.session.provider.dispose();
    }
  }
  pushAudio = (packet: SpeechAudio): void => {
    if (!this.session.state.enabled || this.session.state.phase !== "ready") {
      return;
    }
    const receivers = this.session.state.receivers;
    const known = receivers.find((r) => r.id === packet.receiver.id);
    if (!known || known.label !== packet.receiver.label) {
      // Refresh a renamed receiver without changing the labels on past calls.
      this.session.state.receivers = known
        ? receivers.map((r) => (r === known ? packet.receiver : r))
        : [...receivers, packet.receiver].slice(-200);
      this.session.publish();
    }
    if (this.session.config.receivers[packet.receiver.id]?.enabled === false) {
      return;
    }
    if (
      this.inputPackets >= 128 ||
      this.inputBytes + packet.samples.byteLength > 4 * 1024 * 1024
    ) {
      this.session.state.inputDrops++;
      this.session.emit({
        type: "transcription.dropped",
        reason:
          "Speech preparation queue full; PCM packet discarded. A sample gap starts a new segment.",
        transmission: {
          id: crypto.randomUUID(),
          receiver: packet.receiver,
          startedAt: packet.referenceMs + packet.startSeconds * 1000,
          endedAt:
            packet.referenceMs +
            packet.startSeconds * 1000 +
            (packet.samples.length / packet.channels / packet.sampleRate) *
              1000,
          durationMs:
            (packet.samples.length / packet.channels / packet.sampleRate) * 1000
        }
      });
      if (this.session.state.inputDrops % 10 === 1) {
        this.session.publish();
      }
      return;
    }
    this.inputPackets++;
    this.inputBytes += packet.samples.byteLength;
    this.worker?.postMessage({type: "audio", packet}, [packet.samples.buffer]);
  };
  endInput = (reason: string): void => {
    this.worker?.postMessage({type: "end", reason});
  };
  benchmark(file: File, seconds = 30): void {
    if (this.session.state.phase !== "ready" || !this.worker) {
      throw Error("Enable transcription and wait for the model first.");
    }
    if (![1, 3, 5, 10, 15, 30].includes(seconds)) {
      throw Error("Choose a benchmark duration between 1 and 30 seconds.");
    }
    this.worker.postMessage({
      type: "benchmark",
      file,
      seconds,
      prompt: this.session.config.prompt
    });
  }
  async disable(reason = "Transcription disabled"): Promise<void> {
    this.session.generation++;
    this.session.state.enabled = false;
    this.session.state.phase = "disabled";
    this.session.state.runtime = undefined;
    this.inputPackets = 0;
    this.inputBytes = 0;
    this.worker?.terminate();
    this.worker = undefined;
    this.session.abort?.abort();
    this.session.abort = undefined;
    for (const item of [
      ...this.session.queue,
      ...(this.session.active ? [this.session.active] : [])
    ]) {
      drop(this.session, item.request, reason);
    }
    for (const id of this.session.captures) {
      const row = this.session.state.rows.find((r) => r.id === id);
      if (row?.status === "capturing") {
        this.session.update(row, {status: "filtered", error: reason});
      }
    }
    this.session.queue = [];
    this.session.active = undefined;
    this.session.captures.clear();
    this.session.initialized = false;
    this.session.publish();
    await this.session.provider.dispose();
  }
  async dispose(): Promise<void> {
    this.session.historyVersion++;
    clearInterval(this.session.maintenance);
    this.session.maintenance = undefined;
    await this.disable();
    this.session.listeners.clear();
    this.session.events.clear();
  }
  get models(): ModelStore {
    return this.session.models;
  }
  getSnapshot = (): TranscriptionState => this.session.getSnapshot();
  getConfig = (): TranscriptionConfig => this.session.getConfig();
  subscribe = (listener: () => void): (() => void) =>
    this.session.subscribe(listener);
  onEvent(listener: (e: TranscriptionEvent) => void): () => void {
    return this.session.onEvent(listener);
  }
  restoreHistory(): Promise<void> {
    return this.session.restoreHistory();
  }
  clearHistory(): Promise<void> {
    return this.session.clearHistory();
  }
  receive(event: SegmentEvent): void {
    receive(this.session, event);
  }
  enqueue(request: TranscriptionRequest): void {
    enqueue(this.session, request);
  }
}

export type {TranscriptionOptions} from "./session";
