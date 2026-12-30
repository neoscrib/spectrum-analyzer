import type {TranscriptionResult} from "./types";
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
async function dispose() {
  await native?._stt_free();
  native?.PThread?.terminateAllThreads();
  native = undefined;
}
function allocate(bytes: Uint8Array) {
  const p = native!._malloc(bytes.byteLength);
  if (!p) {
    throw Error("Insufficient WASM memory; choose a smaller model.");
  }
  native!.HEAPU8.set(bytes, p);
  return p;
}
self.onmessage = async ({data}) => {
  try {
    if (data.type === "initialize") {
      await dispose();
      let engine = "simd-single";
      let threads = 1;
      let fallback: string | undefined;
      const start = performance.now();
      let gpuActive = false;
      async function load(mode: string) {
        const url = new URL(
          `${import.meta.env.BASE_URL}whisper/whisper-${mode}.js`,
          self.location.origin
        ).href;
        const factory = (await import(/* @vite-ignore */ url)).default;
        return (await factory({
          inferenceThreads: data.threads,
          print: () => {},
          printErr: (line: string) => {
            if (line.includes("using WebGPU backend")) {
              gpuActive = true;
            }
          }
        })) as Native;
      }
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
      postMessage({
        id: data.id,
        result: {
          engine,
          threads,
          fallback,
          initializationMs: performance.now() - start,
          memoryBytes: native.HEAPU8.byteLength
        }
      });
    } else if (data.type === "transcribe") {
      if (!native) {
        throw Error("Initialize the speech model first.");
      }
      const samples = data.audio as Float32Array;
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
        postMessage({id: data.id, result});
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
      postMessage({id: data.id, result: null});
    }
  } catch (error) {
    postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error)
    });
  }
};
