import {isRecord} from "../json";
import type {
  TranscriptionResult,
  InferenceRequest,
  InferenceReply,
  ProviderRuntime
} from "./types";

interface Native {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _stt_init(
    bytes: number,
    size: number,
    vad: number,
    vadSize: number,
    threads: number
  ): number | Promise<number>;
  _stt_run(
    samples: number,
    length: number,
    prompt: number,
    threshold: number
  ): number | Promise<number>;
  _stt_result(): number;
  _stt_free(): void | Promise<void>;
  UTF8ToString(pointer: number): string;
  PThread?: {terminateAllThreads(): void};
}
let native: Native | undefined;
const dispose = async () => {
  await native?._stt_free();
  native?.PThread?.terminateAllThreads();
  native = undefined;
};
const allocate = (bytes: Uint8Array) => {
  const p = native!._malloc(bytes.byteLength);
  if (!p) {
    throw Error("Insufficient WASM memory; choose a smaller model.");
  }
  native!.HEAPU8.set(bytes, p);
  return p;
};
interface WhisperFactoryOptions {
  inferenceThreads: number;
  print: () => void;
  printErr: (line: string) => void;
}
type Factory = (options: WhisperFactoryOptions) => Promise<Native>;
const isFactory = (value: unknown): value is Factory =>
  typeof value === "function";
const reply = (message: InferenceReply): void => postMessage(message);
self.onmessage = async ({data}: MessageEvent<InferenceRequest>) => {
  try {
    if (data.type === "initialize") {
      await dispose();
      let engine: ProviderRuntime["engine"] = "simd-single";
      let threads = 1;
      let fallback: string | undefined;
      const start = performance.now();
      let gpuActive = false;
      const load = async (mode: string) => {
        const url = new URL(
          `${import.meta.env.BASE_URL}whisper/whisper-${mode}.js`,
          self.location.origin
        ).href;
        const module: unknown = await import(/* @vite-ignore */ url);
        if (!isRecord(module) || !isFactory(module.default)) {
          throw Error("Whisper runtime did not load.");
        }
        return module.default({
          inferenceThreads: data.threads,
          print: () => {},
          printErr: (line: string) => {
            if (line.includes("using WebGPU backend")) {
              gpuActive = true;
            }
          }
        });
      };
      if (data.gpu) {
        native = await load("webgpu");
        engine = "webgpu";
      } else if (
        data.threads > 1 &&
        self.crossOriginIsolated &&
        typeof SharedArrayBuffer !== "undefined"
      ) {
        try {
          native = await load("threads");
          engine = "simd-threads";
          threads = data.threads;
        } catch (error) {
          await dispose();
          fallback = String(error);
        }
      } else if (data.threads > 1) {
        fallback =
          "SharedArrayBuffer / cross-origin isolation unavailable; using one inference thread.";
      }
      if (!native) {
        native = await load("single");
      }
      const bytes = new Uint8Array(data.model);
      const vad = data.vad ? new Uint8Array(data.vad) : new Uint8Array();
      let p = 0;
      let v = 0;
      try {
        p = allocate(bytes);
        if (vad.length) {
          v = allocate(vad);
        }
        if (
          !(await native._stt_init(p, bytes.length, v, vad.length, threads))
        ) {
          throw Error(native.UTF8ToString(native._stt_result()));
        }
        if (data.gpu && !gpuActive) {
          throw Error("Whisper did not activate WebGPU");
        }
      } finally {
        if (p) {
          native._free(p);
        }
        if (v) {
          native._free(v);
        }
      }
      reply({
        id: data.id,
        result: {
          engine,
          threads,
          ...(fallback ? {fallback} : {}),
          initializationMs: performance.now() - start,
          memoryBytes: native.HEAPU8.byteLength
        }
      });
    } else if (data.type === "transcribe") {
      if (!native) {
        throw Error("Initialize the speech model first.");
      }
      const samples = data.audio;
      const prompt = new TextEncoder().encode(data.prompt + "\0");
      let p = 0;
      let t = 0;
      try {
        p = allocate(
          new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)
        );
        t = allocate(prompt);
        if (!(await native._stt_run(p, samples.length, t, data.vadThreshold))) {
          throw Error(native.UTF8ToString(native._stt_result()));
        }
        const result = JSON.parse(
          native.UTF8ToString(native._stt_result())
        ) as TranscriptionResult;
        result.text = result.segments
          .map((s) => s.text)
          .join("")
          .trim();
        reply({id: data.id, result});
      } finally {
        if (p) {
          native._free(p);
        }
        if (t) {
          native._free(t);
        }
      }
    } else if (data.type === "dispose") {
      await dispose();
      reply({id: data.id, result: null});
    }
  } catch (error) {
    reply({
      id: data.id,
      error: error instanceof Error ? error.message : String(error)
    });
  }
};
