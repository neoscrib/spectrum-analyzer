import type {Acceleration} from "../gpu/runtime";
import {readTranscriptionConfig} from "./config";
import {TranscriptHistory} from "./history";
import {ModelStore} from "./model-store";
import {WhisperWasmProvider} from "./provider";
import type {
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

export const terminal = new Set(["completed", "filtered", "failed", "dropped"]);

// Requests also contain owned PCM. Never spread one into a transcript/event.
export const transmissionInfo = (tx: Transmission): Transmission => {
  return {
    id: tx.id,
    receiver: structuredClone(tx.receiver),
    startedAt: tx.startedAt,
    endedAt: tx.endedAt,
    durationMs: tx.durationMs,
    endReason: tx.endReason
  };
};

export interface TranscriptionOptions {
  config?: TranscriptionConfig;
  acceleration?: () => Acceleration;
  provider?: TranscriptionProvider;
  models?: ModelStore;
  history?: TranscriptHistory;
  workerFactory?: () => Worker;
}

export class TranscriptSession {
  readonly models: ModelStore;
  provider: TranscriptionProvider;
  history: TranscriptHistory;
  historyVersion = 0;
  rowOrder: string[] = [];
  config: TranscriptionConfig;
  state: TranscriptionState = {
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
  listeners = new Set<() => void>();
  events = new Set<(e: TranscriptionEvent) => void>();
  queue: QueueItem[] = [];
  active: QueueItem | undefined;
  captures = new Set<string>();
  processedIds = new Set<string>();
  generation = 0;
  abort: AbortController | undefined;
  initialized = false;
  maintenance: ReturnType<typeof setInterval> | undefined;
  constructor(options: TranscriptionOptions) {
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
  }
  getSnapshot = (): TranscriptionState => this.state;
  getConfig = (): TranscriptionConfig => structuredClone(this.config);
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  onEvent(listener: (event: TranscriptionEvent) => void): () => void {
    this.events.add(listener);
    return () => {
      this.events.delete(listener);
    };
  }
  emit(event: Omit<TranscriptionEvent, "at">): void {
    const complete = {...event, at: Date.now()};
    for (const listener of this.events) {
      try {
        listener(complete);
      } catch (error) {
        console.error("Transcription subscriber failed", error);
      }
    }
  }
  publish(): void {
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
  row(tx: Transmission): TransmissionTranscript {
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
  update(
    tx: Transmission,
    patch: Partial<TransmissionTranscript>
  ): TransmissionTranscript {
    const row = {...this.row(tx), ...patch};
    this.state.rows = this.state.rows.map((r) => (r.id === tx.id ? row : r));
    this.historyVersion++;
    return row;
  }
  save(row: TransmissionTranscript): void {
    if (this.config.persist) {
      void this.history.save(row, this.config).catch((e) => {
        this.state.error = String(e);
        this.publish();
      });
    }
  }
  async restoreHistory(): Promise<void> {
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
  async clearHistory(): Promise<void> {
    this.historyVersion++;
    this.state.rows = [];
    this.rowOrder = [];
    this.publish();
    await this.history.clear();
  }
}
