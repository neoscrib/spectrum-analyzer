import {readTranscriptionConfig, validateTranscription} from "./config";
import {TranscriptHistory} from "./history";
import {ModelStore} from "./model-store";
import {WhisperWasmProvider} from "./provider";
import {speechModel} from "./models";
import {appendTranscript} from "./text";
import type {SegmentEvent} from "./segmenter";
import type {
  SpeechAudio,
  TranscriptionConfig,
  TranscriptionEvent,
  TranscriptionProvider,
  TranscriptionRequest,
  TranscriptionState,
  Transmission,
  TransmissionTranscript
} from "./types";

type QueueItem = {
  request: TranscriptionRequest;
  queuedAt: number;
  audioMs: number;
};
const terminal = new Set(["completed", "filtered", "failed", "dropped"]);
// Requests also contain owned PCM. Never spread one into a transcript/event.
function transmissionInfo(tx: Transmission): Transmission {
  return {
    id: tx.id,
    receiver: structuredClone(tx.receiver),
    startedAt: tx.startedAt,
    endedAt: tx.endedAt,
    durationMs: tx.durationMs,
    endReason: tx.endReason
  };
}
/** Public application service. Consumers subscribe to typed events without
 * knowing about React, Whisper, or either worker's protocol. */
export class TranscriptionController {
  readonly models: ModelStore;
  private provider: TranscriptionProvider;
  private history: TranscriptHistory;
  private historyVersion = 0;
  private rowOrder: string[] = [];
  private config: TranscriptionConfig;
  private state: TranscriptionState = {
    enabled: false,
    phase: "disabled",
    progress: 0,
    queueDepth: 0,
    processed: 0,
    dropped: 0,
    failed: 0,
    inputDrops: 0,
    lastRtf: 0,
    lastAudioMs: 0,
    lastInferenceMs: 0,
    lastQueueMs: 0,
    rows: [],
    receivers: []
  };
  private listeners = new Set<() => void>();
  private events = new Set<(e: TranscriptionEvent) => void>();
  private worker?: Worker;
  private queue: QueueItem[] = [];
  private active?: QueueItem;
  private captures = new Set<string>();
  private processedIds = new Set<string>();
  private generation = 0;
  private abort?: AbortController;
  private initialized = false;
  private inputPackets = 0;
  private inputBytes = 0;
  private maintenance?: ReturnType<typeof setInterval>;
  constructor(
    options: {
      config?: TranscriptionConfig;
      acceleration?: () => import("../gpu/runtime").Acceleration;
      provider?: TranscriptionProvider;
      models?: ModelStore;
      history?: TranscriptHistory;
      workerFactory?: () => Worker;
    } = {}
  ) {
    this.config = structuredClone(options.config ?? readTranscriptionConfig());
    this.models = options.models ?? new ModelStore();
    this.history = options.history ?? new TranscriptHistory();
    this.provider =
      options.provider ??
      new WhisperWasmProvider(
        this.models,
        (model, progress) => {
          if (this.state.enabled) {
            this.state.progress = progress;
            this.emit({type: "model.loading", model, progress});
            this.publish();
          }
        },
        options.acceleration
      );
    this.workerFactory =
      options.workerFactory ??
      (() =>
        new Worker(new URL("./audio.worker.ts", import.meta.url), {
          type: "module",
          name: "speech-preparation"
        }));
  }
  private workerFactory: () => Worker;
  getSnapshot = () => this.state;
  getConfig = () => structuredClone(this.config);
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  onEvent(listener: (event: TranscriptionEvent) => void) {
    this.events.add(listener);
    return () => {
      this.events.delete(listener);
    };
  }
  private emit(event: Omit<TranscriptionEvent, "at">) {
    const complete = {...event, at: Date.now()};
    for (const listener of this.events) {
      try {
        listener(complete);
      } catch (error) {
        console.error("Transcription subscriber failed", error);
      }
    }
  }
  private publish() {
    this.state = {
      ...this.state,
      queueDepth: this.queue.length,
      rows: [...this.state.rows].sort((a, b) => a.startedAt - b.startedAt),
      receivers: [...this.state.receivers]
    };
    for (const listener of this.listeners) {
      listener();
    }
  }
  private row(tx: Transmission): TransmissionTranscript {
    let row = this.state.rows.find((r) => r.id === tx.id);
    if (!row) {
      row = {
        ...transmissionInfo(tx),
        text: "",
        language: "en",
        model: this.config.model,
        provider: this.provider.id ?? "whisper.cpp",
        status: "capturing",
        inferenceDurationMs: 0,
        queueDurationMs: 0,
        segments: [],
        chunks: 0
      };
      if (this.state.rows.length >= 200) {
        const protectedIds = new Set([
          ...this.captures,
          ...this.queue.map((q) => q.request.id),
          ...(this.active ? [this.active.request.id] : [])
        ]);
        const oldest =
          this.rowOrder.find((id) => !protectedIds.has(id)) ?? this.rowOrder[0];
        this.state.rows = this.state.rows.filter((r) => r.id !== oldest);
        this.rowOrder = this.rowOrder.filter((id) => id !== oldest);
      }
      this.state.rows.push(row);
      this.rowOrder.push(row.id);
      this.historyVersion++;
    }
    return row;
  }
  private update(tx: Transmission, patch: Partial<TransmissionTranscript>) {
    const row = {...this.row(tx), ...patch};
    this.state.rows = this.state.rows.map((r) => (r.id === tx.id ? row : r));
    this.historyVersion++;
    return row;
  }
  private save(row: TransmissionTranscript) {
    if (this.config.persist) {
      void this.history.save(row, this.config).catch((e) => {
        this.state.error = String(e);
        this.publish();
      });
    }
  }
  async restoreHistory() {
    if (!this.config.persist) {
      return;
    }
    const version = this.historyVersion;
    if (!this.maintenance) {
      this.maintenance = setInterval(() => void this.restoreHistory(), 60000);
    }
    try {
      const rows = await this.history.load(this.config);
      if (version !== this.historyVersion) {
        return;
      }
      const current = this.state.rows.filter((r) => !terminal.has(r.status));
      const activeIds = new Set(current.map((r) => r.id));
      // Storage returns newest-save-first. Select membership by receipt/save
      // time, then display in RF chronology. Old replay dates must stay visible.
      const saved = rows
        .filter((r) => !activeIds.has(r.id))
        .slice(0, Math.max(0, 200 - current.length));
      this.state.rows = [...saved, ...current].sort(
        (a, b) => a.startedAt - b.startedAt
      );
      this.rowOrder = [...saved]
        .reverse()
        .map((r) => r.id)
        .concat(current.map((r) => r.id));
      this.publish();
    } catch (error) {
      this.state.error = String(error);
      this.publish();
    }
  }
  async configure(config: TranscriptionConfig) {
    validateTranscription(config);
    speechModel(config.model);
    const reload =
      config.model !== this.config.model ||
      config.threads !== this.config.threads ||
      config.vad !== this.config.vad ||
      config.vadThreshold !== this.config.vadThreshold;
    const enabled = this.state.enabled;
    const startSaving = config.persist && !this.config.persist;
    if (reload && enabled) {
      await this.disable("model configuration changed");
    }
    this.config = structuredClone(config);
    try {
      localStorage.setItem("spectrum-transcription-v1", JSON.stringify(config));
    } catch {
      /* Preferences can remain session-only. */
    }
    this.worker?.postMessage({type: "configure", config: this.config});
    if (startSaving) {
      for (const row of this.state.rows) {
        if (terminal.has(row.status)) {
          this.save(row);
        }
      }
    }
    // Storage must not delay the enable toggle or occupy the radio's path.
    if (config.persist) {
      void this.restoreHistory();
    }
    if (reload && enabled) {
      await this.enable();
    }
    this.publish();
  }
  async enable() {
    if (this.state.enabled) {
      return;
    }
    const generation = ++this.generation;
    this.abort = new AbortController();
    this.initialized = false;
    this.state = {
      ...this.state,
      enabled: true,
      phase: "loading",
      error: undefined,
      progress: 0,
      runtime: undefined
    };
    this.publish();
    this.emit({type: "model.loading", model: this.config.model});
    try {
      const runtime = await this.provider.initialize(
        this.config,
        this.abort.signal
      );
      if (generation !== this.generation) {
        return;
      }
      this.initialized = true;
      this.state.runtime = runtime;
      this.state.phase = "ready";
      this.worker = this.workerFactory();
      this.worker.onmessage = ({
        data
      }: MessageEvent<
        | SegmentEvent
        | {type: "ack"; bytes: number}
        | {type: "error"; error: string}
      >) => {
        if (generation !== this.generation) {
          return;
        }
        if (data.type === "ack") {
          this.inputPackets = Math.max(0, this.inputPackets - 1);
          this.inputBytes = Math.max(0, this.inputBytes - data.bytes);
        } else if (data.type === "error") {
          this.state.error = data.error;
          this.publish();
        } else {
          this.receive(data);
        }
      };
      this.worker.onerror = (e) => {
        void this.disable("Audio preparation failed");
        this.state.error = e.message;
        this.publish();
      };
      this.worker.postMessage({type: "configure", config: this.config});
      this.emit({type: "model.ready", model: this.config.model});
      this.publish();
      void this.pump();
    } catch (error) {
      if (generation !== this.generation) {
        return;
      }
      this.state.phase = "error";
      this.state.error = error instanceof Error ? error.message : String(error);
      this.emit({
        type: "model.error",
        model: this.config.model,
        reason: this.state.error
      });
      this.publish();
      await this.provider.dispose();
    }
  }
  pushAudio = (packet: SpeechAudio) => {
    if (!this.state.enabled || this.state.phase !== "ready") {
      return;
    }
    if (!this.state.receivers.some((r) => r.id === packet.receiver.id)) {
      this.state.receivers.push(packet.receiver);
      this.state.receivers = this.state.receivers.slice(-200);
      this.publish();
    }
    if (this.config.receivers[packet.receiver.id]?.enabled === false) {
      return;
    }
    if (
      this.inputPackets >= 128 ||
      this.inputBytes + packet.samples.byteLength > 4 * 1024 * 1024
    ) {
      this.state.inputDrops++;
      this.emit({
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
      if (this.state.inputDrops % 10 === 1) {
        this.publish();
      }
      return;
    }
    this.inputPackets++;
    this.inputBytes += packet.samples.byteLength;
    this.worker?.postMessage({type: "audio", packet}, [packet.samples.buffer]);
  };
  endInput = (reason: string) => {
    this.worker?.postMessage({type: "end", reason});
  };
  benchmark(file: File, seconds = 30) {
    if (this.state.phase !== "ready" || !this.worker) {
      throw Error("Enable transcription and wait for the model first.");
    }
    if (![1, 3, 5, 10, 15, 30].includes(seconds)) {
      throw Error("Choose a benchmark duration between 1 and 30 seconds.");
    }
    this.worker.postMessage({
      type: "benchmark",
      file,
      seconds,
      prompt: this.config.prompt
    });
  }
  /** Worker and deterministic integration-test boundary; requests own their PCM. */
  receive(event: SegmentEvent) {
    if (!this.state.enabled) {
      return;
    }
    if (event.type === "started") {
      this.captures.add(event.transmission.id);
      this.row(event.transmission);
      this.emit({
        type: "transmission.started",
        transmission: transmissionInfo(event.transmission)
      });
    } else if (event.type === "ended") {
      this.captures.delete(event.transmission.id);
      const old = this.row(event.transmission);
      const pending =
        this.active?.request.id === old.id ||
        this.queue.some((q) => q.request.id === old.id);
      const replacementStatus = () => {
        if (old.status === "dropped" || old.status === "failed") {
          return old.status;
        }
        if (event.discarded) {
          return "filtered";
        }
        if (old.text) {
          return "completed";
        }
        return "filtered";
      };
      const row = this.update(event.transmission, {
        ...transmissionInfo(event.transmission),
        ...(!pending
          ? {
              status: replacementStatus()
            }
          : {})
      });
      this.emit({
        type: "transmission.completed",
        transmission: transmissionInfo(event.transmission)
      });
      if (!pending) {
        this.save(row);
      }
    } else {
      this.enqueue(event.request);
    }
    this.publish();
  }
  enqueue(request: TranscriptionRequest) {
    if (!this.state.enabled) {
      return;
    }
    if (this.config.receivers[request.receiver.id]?.enabled === false) {
      this.drop(request, "Receiver transcription disabled");
      return;
    }
    const audioMs = request.audio.length / 16;
    if (!audioMs || audioMs > 30000 || !Number.isFinite(audioMs)) {
      throw Error(
        "Speech segments must contain at most 30 seconds of 16 kHz PCM."
      );
    }
    if (
      this.queue.length >= 8 ||
      this.queue.reduce((n, q) => n + q.audioMs, 0) + audioMs > 120000
    ) {
      this.drop(
        request,
        "Inference queue full (8 waiting segments / 120 seconds); newest segment discarded."
      );
      return;
    }
    const row = this.update(request, {
      endedAt: request.endedAt,
      durationMs: request.durationMs,
      status: "queued"
    });
    this.queue.push({request, queuedAt: performance.now(), audioMs});
    this.emit({type: "transcription.queued", transcript: row});
    this.publish();
    void this.pump();
  }
  private drop(tx: Transmission, reason: string) {
    this.state.dropped++;
    const row = this.update(tx, {status: "dropped", error: reason});
    this.emit({type: "transcription.dropped", transcript: row, reason});
    this.save(row);
    this.publish();
  }
  private async pump() {
    if (
      this.active ||
      !this.state.enabled ||
      this.state.phase !== "ready" ||
      !this.queue.length
    ) {
      return;
    }
    const generation = this.generation;
    const item = this.queue.shift()!;
    this.active = item;
    const request = item.request;
    const wait = performance.now() - item.queuedAt;
    const row = this.update(request, {status: "transcribing"});
    this.emit({type: "transcription.started", transcript: row});
    this.publish();
    let started = performance.now();
    try {
      if (!this.initialized) {
        this.state.runtime = await this.provider.initialize(
          this.config,
          this.abort?.signal
        );
        this.initialized = true;
      }
      started = performance.now();
      const result = await this.provider.transcribe(
        request,
        this.abort?.signal
      );
      if (generation !== this.generation) {
        return;
      }
      const inference = performance.now() - started;
      const old = this.row(request);
      const text = appendTranscript(
        old.text,
        result.text,
        request.overlapMs > 0
      );
      const segments = result.segments.map((s) => ({
        ...s,
        startMs: s.startMs + request.audioStartedAt - old.startedAt,
        endMs: s.endMs + request.audioStartedAt - old.startedAt
      }));
      let segmentCharacters = 0;
      const retainedSegments = [...old.segments, ...segments]
        .slice(-1000)
        .reverse()
        .filter((s) => {
          segmentCharacters += s.text.length;
          return segmentCharacters <= 64000;
        })
        .reverse();
      const stillPending = this.queue.some((q) => q.request.id === old.id);
      const transcriptStatus = () => {
        if (stillPending) {
          return "queued";
        }
        if (this.captures.has(old.id)) {
          return "capturing";
        }
        if (text) {
          return "completed";
        }
        return "filtered";
      };
      const completed = this.update(request, {
        text: text.slice(0, 64000),
        truncated: old.truncated || text.length > 64000,
        status: transcriptStatus(),
        chunks: old.chunks + 1,
        inferenceDurationMs: old.inferenceDurationMs + inference,
        queueDurationMs: old.queueDurationMs + wait,
        segments: retainedSegments,
        averageLogProbability: result.averageLogProbability,
        noSpeechProbability: result.noSpeechProbability,
        vadMaxProbability: result.vadMaxProbability
      });
      if (!this.processedIds.has(old.id)) {
        this.state.processed++;
        this.processedIds.add(old.id);
        if (this.processedIds.size > 1000) {
          this.processedIds.delete(this.processedIds.values().next().value!);
        }
      }
      this.state.lastRtf = inference / item.audioMs;
      this.state.lastAudioMs = item.audioMs;
      this.state.lastInferenceMs = inference;
      this.state.lastQueueMs = wait;
      if (this.state.runtime) {
        this.state.runtime = {
          ...this.state.runtime,
          memoryBytes: result.memoryBytes
        };
      }
      this.emit({type: "transcription.completed", transcript: completed});
      this.save(completed);
    } catch (error) {
      if (generation !== this.generation) {
        return;
      }
      this.initialized = false;
      await this.provider.dispose();
      this.state.failed++;
      const reason = error instanceof Error ? error.message : String(error);
      const failed = this.update(request, {status: "failed", error: reason});
      this.emit({type: "transcription.failed", transcript: failed, reason});
      this.save(failed);
    } finally {
      if (generation === this.generation) {
        this.active = undefined;
        this.publish();
        void this.pump();
      }
    }
  }
  async disable(reason = "Transcription disabled") {
    this.generation++;
    this.state.enabled = false;
    this.state.phase = "disabled";
    this.state.runtime = undefined;
    this.inputPackets = 0;
    this.inputBytes = 0;
    this.worker?.terminate();
    this.worker = undefined;
    this.abort?.abort();
    this.abort = undefined;
    for (const item of [...this.queue, ...(this.active ? [this.active] : [])]) {
      this.drop(item.request, reason);
    }
    for (const id of this.captures) {
      const row = this.state.rows.find((r) => r.id === id);
      if (row?.status === "capturing") {
        this.update(row, {status: "filtered", error: reason});
      }
    }
    this.queue = [];
    this.active = undefined;
    this.captures.clear();
    this.initialized = false;
    this.publish();
    await this.provider.dispose();
  }
  async clearHistory() {
    this.historyVersion++;
    this.state.rows = [];
    this.rowOrder = [];
    this.publish();
    await this.history.clear();
  }
  async dispose() {
    this.historyVersion++;
    clearInterval(this.maintenance);
    this.maintenance = undefined;
    await this.disable();
    this.listeners.clear();
    this.events.clear();
  }
}
