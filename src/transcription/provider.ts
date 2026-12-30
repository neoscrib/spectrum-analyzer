import {
  bounded,
  choose,
  fallback,
  probe,
  report,
  type Acceleration
} from "../gpu/runtime";
import {ModelStore} from "./model-store";
import {validateTranscription} from "./config";
import {gpsSimdSupported} from "../dsp/gps-wasm";
import type {
  TranscriptionConfig,
  TranscriptionProvider,
  TranscriptionRequest,
  TranscriptionResult,
  ProviderRuntime,
  InferenceCommands,
  InferenceResults,
  InferenceReply
} from "./types";

export class WhisperWasmProvider implements TranscriptionProvider {
  readonly id = "whisper.cpp";
  private worker: Worker | undefined;
  private next = 0;
  private pending = new Map<
    number,
    {resolve: (r: unknown) => void; reject: (e: Error) => void}
  >();
  private runtime?: ProviderRuntime;
  private config?: TranscriptionConfig;
  constructor(
    private models = new ModelStore(),
    private progress: (id: string, p: number) => void = () => {},
    private mode: () => Acceleration = () => "cpu"
  ) {}
  private request<K extends keyof InferenceCommands>(
    type: K,
    fields: InferenceCommands[K],
    transfer: Transferable[] = [],
    signal?: AbortSignal
  ): Promise<InferenceResults[K]> {
    if (!this.worker) {
      return Promise.reject(Error("Speech worker is unavailable."));
    }
    if (signal?.aborted) {
      return Promise.reject(
        new DOMException("Transcription cancelled", "AbortError")
      );
    }
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const abort = () => this.terminate("Transcription cancelled");
      signal?.addEventListener("abort", abort, {once: true});
      const clear = () => signal?.removeEventListener("abort", abort);
      this.pending.set(id, {
        resolve: (r) => {
          clear();
          // Each response is delivered once, by the ID allocated for this command.
          resolve(r as InferenceResults[K]);
        },
        reject: (e) => {
          clear();
          reject(e);
        }
      });
      try {
        this.worker!.postMessage({id, type, ...fields}, transfer);
      } catch (error) {
        this.pending.delete(id);
        clear();
        reject(error);
      }
    });
  }
  async initialize(
    config: TranscriptionConfig,
    signal?: AbortSignal
  ): Promise<ProviderRuntime> {
    validateTranscription(config);
    signal?.throwIfAborted();
    this.vadThreshold = config.vadThreshold;
    if (!gpsSimdSupported()) {
      throw Error("Local Whisper requires WebAssembly SIMD support.");
    }
    await this.models.ensure(
      config.model,
      (p) => this.progress(config.model, p),
      signal
    );
    if (config.vad) {
      await this.models.ensure(
        "silero-v6.2.0",
        (p) => this.progress("silero-v6.2.0", p),
        signal
      );
    }
    await this.dispose();
    signal?.throwIfAborted();
    const mode = this.mode();
    const label = "Whisper · " + config.model;
    this.config = config;
    if (mode !== "cpu") {
      try {
        if (!("promising" in WebAssembly)) {
          throw Error("WebAssembly promise integration unavailable");
        }
        await probe();
        signal?.throwIfAborted();
        // Run calibration sequentially. Never keep two copies of a large
        // model resident, and never use a user's recording for calibration.
        let cpu = 0;
        if (mode === "auto") {
          await this.start(config, false, signal);
          cpu = await this.benchmark(signal);
          await this.dispose();
        }
        const runtime = await this.start(config, true, signal);
        if (mode === "gpu") {
          report({
            workload: label,
            backend: "WebGPU",
            reason: "Selected by preference"
          });
          return (this.runtime = runtime);
        }
        const gpu = await this.benchmark(signal);
        if (choose(mode, label, cpu, gpu)) {
          return (this.runtime = runtime);
        }
        await this.dispose();
      } catch (e) {
        signal?.throwIfAborted();
        this.terminate("GPU initialization failed");
        fallback(label, e);
      }
    }
    return (this.runtime = await this.start(config, false, signal));
  }
  private async benchmark(signal?: AbortSignal) {
    const audio = new Float32Array(32000);
    const run = () =>
      bounded(
        this.request(
          "transcribe",
          {audio, prompt: "", vadThreshold: -1},
          [],
          signal
        ),
        30000,
        "Speech calibration timed out"
      );
    await run();
    const start = performance.now();
    await run();
    return performance.now() - start;
  }
  private async start(
    config: TranscriptionConfig,
    gpu: boolean,
    signal?: AbortSignal
  ) {
    signal?.throwIfAborted();
    const model = await this.models.load(config.model);
    const vad = config.vad
      ? await this.models.load("silero-v6.2.0")
      : undefined;
    if (signal?.aborted) {
      throw new DOMException("Model loading cancelled", "AbortError");
    }
    this.worker = new Worker(
      new URL("./inference.worker.ts", import.meta.url),
      {type: "module", name: "whisper-inference"}
    );
    this.worker.onmessage = ({data}: MessageEvent<InferenceReply>) => {
      const p = this.pending.get(data.id);
      if (!p) {
        return;
      }
      this.pending.delete(data.id);
      if ("error" in data) {
        p.reject(Error(data.error));
      } else {
        p.resolve(data.result);
      }
    };
    this.worker.onerror = (event) =>
      this.terminate(
        event.message || "Whisper worker failed; try a smaller model."
      );
    this.worker.onmessageerror = () =>
      this.terminate("Whisper returned an unreadable result.");
    const timer = setTimeout(
      () =>
        this.terminate(
          "Speech model initialization timed out. Try a smaller model or reload the app."
        ),
      120000
    );
    try {
      return await this.request(
        "initialize",
        {model, vad, gpu, threads: config.threads},
        [model, ...(vad ? [vad] : [])],
        signal
      );
    } finally {
      clearTimeout(timer);
    }
  }
  async transcribe(
    request: TranscriptionRequest,
    signal?: AbortSignal
  ): Promise<TranscriptionResult> {
    const run = (gpu: boolean) =>
      this.request(
        "transcribe",
        {
          audio: request.audio,
          prompt: request.prompt,
          vadThreshold: this.vadThreshold
        },
        gpu ? [] : [request.audio.buffer],
        signal
      );
    const runtime = this.runtime;
    const config = this.config;
    if (runtime?.engine !== "webgpu" || !config) {
      return run(false);
    }
    // Retain this one clip until the worker replies. A device loss, crash
    // or timeout can then retry it from the offline model store.
    try {
      return await bounded(run(true), 60000, "Whisper GPU timed out");
    } catch (e) {
      signal?.throwIfAborted();
      this.terminate("Whisper GPU unavailable");
      fallback("Whisper · " + config.model, e);
      const cpu = await this.start(config, false, signal);
      Object.assign(runtime, cpu, {
        fallback: "WebGPU unavailable. Retried on CPU."
      });
      return run(false);
    }
  }
  vadThreshold = 0.35;
  private terminate(reason: string) {
    this.worker?.terminate();
    this.worker = undefined;
    for (const p of this.pending.values()) {
      p.reject(Error(reason));
    }
    this.pending.clear();
  }
  async dispose(): Promise<void> {
    const worker = this.worker;
    if (!worker) {
      return;
    }
    if (!this.pending.size) {
      await Promise.race([
        this.request("dispose", {}),
        new Promise((resolve) => setTimeout(resolve, 500))
      ]).catch(() => {});
    }
    this.terminate("Speech worker disposed");
  }
}
