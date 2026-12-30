export interface TranscriptionConfig {
  model: string;
  threads: number;
  vad: boolean;
  vadThreshold: number;
  prompt: string;
  preRollMs: number;
  postRollMs: number;
  hangMs: number;
  minMs: number;
  maxMs: number;
  overlapMs: number;
  energyDbfs: number;
  receivers: Record<string, {enabled?: boolean; prompt?: string | undefined}>;
  persist: boolean;
  retentionHours: number;
  storageMb: number;
}
export interface SpeechReceiver {
  id: string;
  label: string;
  frequencyHz: number;
  modulation: string;
  source: "live" | "test" | "replay" | "file";
  talkgroup?: number;
  sourceRadioId?: number;
  sourceRadioAlias?: string;
  destinationRadioId?: number;
  ran?: number;
  slot?: number | undefined;
  signalLevelDbfs?: number;
  bandwidthHz?: number;
  recordingFilename?: string | undefined;
}
export interface SpeechAudio {
  epoch: string;
  streamId: string;
  receiver: SpeechReceiver;
  samples: Float32Array;
  sampleRate: number;
  channels: 1 | 2;
  startSeconds: number;
  referenceMs: number;
  gate?: boolean;
}
export interface Transmission {
  id: string;
  receiver: SpeechReceiver;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  endReason?: string | undefined;
}
export interface TranscriptionRequest extends Transmission {
  audioStartedAt: number;
  chunk: number;
  overlapMs: number;
  audio: Float32Array;
  prompt: string;
}
export interface TranscriptSegment {
  text: string;
  startMs: number;
  endMs: number;
  averageLogProbability?: number;
  noSpeechProbability?: number;
}
export interface TranscriptionResult {
  text: string;
  segments: TranscriptSegment[];
  averageLogProbability?: number;
  noSpeechProbability?: number;
  vadMaxProbability?: number;
  filteredByVad?: boolean;
  memoryBytes: number;
}
export interface ProviderRuntime {
  engine: "simd-single" | "simd-threads" | "webgpu";
  threads: number;
  initializationMs: number;
  memoryBytes: number;
  fallback?: string;
}
export interface TranscriptionProvider {
  readonly id?: string;
  initialize(
    config: TranscriptionConfig,
    signal?: AbortSignal
  ): Promise<ProviderRuntime>;
  transcribe(
    request: TranscriptionRequest,
    signal?: AbortSignal
  ): Promise<TranscriptionResult>;
  dispose(): Promise<void>;
}
export interface TransmissionTranscript extends Transmission {
  text: string;
  language: "en";
  model: string;
  provider: string;
  status:
    | "capturing"
    | "queued"
    | "transcribing"
    | "completed"
    | "filtered"
    | "failed"
    | "dropped";
  inferenceDurationMs: number;
  queueDurationMs: number;
  segments: TranscriptSegment[];
  chunks: number;
  error?: string | undefined;
  averageLogProbability?: number | undefined;
  noSpeechProbability?: number | undefined;
  vadMaxProbability?: number | undefined;
  truncated?: boolean;
}
export type TranscriptionEvent = {
  type:
    | "transmission.started"
    | "transmission.completed"
    | "transcription.queued"
    | "transcription.started"
    | "transcription.completed"
    | "transcription.failed"
    | "transcription.dropped"
    | "model.loading"
    | "model.ready"
    | "model.error";
  at: number;
  transmission?: Transmission;
  transcript?: TransmissionTranscript;
  reason?: string;
  model?: string;
  progress?: number;
};
export interface TranscriptionState {
  enabled: boolean;
  phase: "disabled" | "loading" | "ready" | "error";
  error?: string | undefined;
  progress: number;
  runtime?: ProviderRuntime | undefined;
  queueDepth: number;
  processed: number;
  dropped: number;
  failed: number;
  inputDrops: number;
  lastRtf: number;
  lastAudioMs: number;
  lastInferenceMs: number;
  lastQueueMs: number;
  rows: TransmissionTranscript[];
  receivers: SpeechReceiver[];
}

// Keep command payloads and results paired across the inference worker boundary.
export interface InferenceCommands {
  initialize: {
    model: ArrayBuffer;
    vad: ArrayBuffer | undefined;
    gpu: boolean;
    threads: number;
  };
  transcribe: {audio: Float32Array; prompt: string; vadThreshold: number};
  dispose: Record<string, never>;
}
export interface InferenceResults {
  initialize: ProviderRuntime;
  transcribe: TranscriptionResult;
  dispose: null;
}
export type InferenceRequest = {
  [K in keyof InferenceCommands]: {id: number; type: K} & (K extends "dispose"
    ? unknown
    : InferenceCommands[K]);
}[keyof InferenceCommands];
export type InferenceReply = {id: number} & (
  {error: string} | {result: InferenceResults[keyof InferenceResults]}
);
