import {type Mock, vi} from "vitest";
import type {
  TranscriptionConfig,
  SpeechReceiver,
  TranscriptionProvider,
  TranscriptionRequest,
  TranscriptionResult
} from "./types";

import {TransmissionSegmenter, type SegmentEvent} from "./segmenter";
import {transcriptionDefaults} from "./config";
import {TranscriptionController} from "./controller";

export interface InferenceFixture {
  controller: TranscriptionController;
  provider: TranscriptionProvider;
  waiting: {
    resolve: (r: TranscriptionResult) => void;
    reject: (e: Error) => void;
  }[];
  worker: {
    postMessage: Mock<
      (message: {type: string}, transfer?: Transferable[]) => void
    >;
    terminate: Mock<() => void>;
    onmessage: null;
    onerror: null;
  };
}

export interface SetupSegmenterResult {
  events: SegmentEvent[];
  s: TransmissionSegmenter;
  push: (ms: number, gate: boolean, value?: number) => void;
}

export const config = (): TranscriptionConfig =>
  structuredClone(transcriptionDefaults);

export const receiver: SpeechReceiver = {
  id: "one",
  label: "Receiver one",
  frequencyHz: 162425000,
  modulation: "NFM",
  source: "test"
};

export const tone = (
  rate: number,
  hz: number,
  seconds = 1
): Float32Array<ArrayBuffer> =>
  Float32Array.from(
    {length: Math.round(rate * seconds)},
    (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate)
  );

export const rms = (x: Float32Array): number =>
  Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

export const segments = (events: SegmentEvent[]): TranscriptionRequest[] =>
  events.filter((e) => e.type === "segment").map((e) => e.request);

export const setupSegmenter = (overrides = {}): SetupSegmenterResult => {
  const events: SegmentEvent[] = [];
  const s = new TransmissionSegmenter(
    {...config(), ...overrides},
    receiver,
    100000,
    (e) => events.push(e)
  );
  let seconds = 0;
  return {
    events,
    s,
    push: (ms: number, gate: boolean, value = 0.2) => {
      s.push(new Float32Array(ms * 16).fill(value), seconds, gate);
      seconds += ms / 1000;
    }
  };
};

export const result: TranscriptionResult = {
  text: "Engine one en route",
  segments: [{text: "Engine one en route", startMs: 0, endMs: 500}],
  memoryBytes: 1024
};

export const request = (id: string): TranscriptionRequest => ({
  id,
  receiver: {...receiver, id},
  startedAt: 1000,
  endedAt: 2000,
  durationMs: 1000,
  audioStartedAt: 1000,
  chunk: 0,
  overlapMs: 0,
  audio: new Float32Array(16000),
  prompt: ""
});

export const setup = (): InferenceFixture => {
  const waiting: {
    resolve: (r: TranscriptionResult) => void;
    reject: (e: Error) => void;
  }[] = [];
  const provider: TranscriptionProvider = {
    initialize: vi.fn<TranscriptionProvider["initialize"]>(async () => ({
      engine: "simd-single" as const,
      threads: 1,
      initializationMs: 1,
      memoryBytes: 1024
    })),
    dispose: vi.fn<TranscriptionProvider["dispose"]>(async () => {}),
    transcribe: vi.fn<TranscriptionProvider["transcribe"]>(
      () =>
        new Promise<TranscriptionResult>((resolve, reject) =>
          waiting.push({resolve, reject})
        )
    )
  };
  const worker = {
    postMessage:
      vi.fn<(message: {type: string}, transfer?: Transferable[]) => void>(),
    terminate: vi.fn<() => void>(),
    onmessage: null,
    onerror: null
  };
  const controller = new TranscriptionController({
    config: config(),
    provider,
    workerFactory: () => worker as unknown as Worker
  });
  return {controller, provider, waiting, worker};
};
