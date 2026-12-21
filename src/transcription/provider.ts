import { ModelStore } from "./model-store";
import { validateTranscription } from "./config";
import { gpsSimdSupported } from "../dsp/gps-wasm";
import type {
  TranscriptionConfig,
  TranscriptionProvider,
  TranscriptionRequest,
  TranscriptionResult,
  ProviderRuntime,
} from "./types";

export class WhisperWasmProvider implements TranscriptionProvider {
  readonly id = "whisper.cpp";
  private worker?: Worker;
  private next = 0;
  private pending = new Map<
    number,
    { resolve: (r: unknown) => void; reject: (e: Error) => void }
  >();
  constructor(
    private models = new ModelStore(),
    private progress: (id: string, p: number) => void = () => {},
  ) {}
  private request<T>(
    type: string,
    fields: Record<string, unknown>,
    transfer: Transferable[] = [],
    signal?: AbortSignal,
  ): Promise<T> {
    if (!this.worker)
      return Promise.reject(Error("Speech worker is unavailable."));
    if (signal?.aborted)
      return Promise.reject(
        new DOMException("Transcription cancelled", "AbortError"),
      );
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const abort = () => this.terminate("Transcription cancelled");
      signal?.addEventListener("abort", abort, { once: true });
      const clear = () => signal?.removeEventListener("abort", abort);
      this.pending.set(id, {
        resolve: (r) => {
          clear();
          resolve(r as T);
        },
        reject: (e) => {
          clear();
          reject(e);
        },
      });
      try {
        this.worker!.postMessage({ id, type, ...fields }, transfer);
      } catch (error) {
        this.pending.delete(id);
        clear();
        reject(error);
      }
    });
  }
  async initialize(
    config: TranscriptionConfig,
    signal?: AbortSignal,
  ): Promise<ProviderRuntime> {
    validateTranscription(config);
    signal?.throwIfAborted();
    this.vadThreshold = config.vadThreshold;
    if (!gpsSimdSupported())
      throw Error("Local Whisper requires WebAssembly SIMD support.");
    await this.models.ensure(
      config.model,
      (p) => this.progress(config.model, p),
      signal,
    );
    if (config.vad)
      await this.models.ensure(
        "silero-v6.2.0",
        (p) => this.progress("silero-v6.2.0", p),
        signal,
      );
    await this.dispose();
    signal?.throwIfAborted();
    const model = await this.models.load(config.model),
      vad = config.vad ? await this.models.load("silero-v6.2.0") : undefined;
    if (signal?.aborted)
      throw new DOMException("Model loading cancelled", "AbortError");
    this.worker = new Worker(
      new URL("./inference.worker.ts", import.meta.url),
      { type: "module", name: "whisper-inference" },
    );
    this.worker.onmessage = ({ data }) => {
      const p = this.pending.get(data.id);
      if (!p) return;
      this.pending.delete(data.id);
      if (data.error) p.reject(Error(data.error));
      else p.resolve(data.result);
    };
    this.worker.onerror = (event) =>
      this.terminate(
        event.message || "Whisper worker failed; try a smaller model.",
      );
    this.worker.onmessageerror = () =>
      this.terminate("Whisper returned an unreadable result.");
    const timer = setTimeout(
      () =>
        this.terminate(
          "Speech model initialization timed out. Try a smaller model or reload the app.",
        ),
      120000,
    );
    try {
      return await this.request<ProviderRuntime>(
        "initialize",
        { model, vad, threads: config.threads },
        [model, ...(vad ? [vad] : [])],
        signal,
      );
    } finally {
      clearTimeout(timer);
    }
  }
  transcribe(
    request: TranscriptionRequest,
    signal?: AbortSignal,
  ): Promise<TranscriptionResult> {
    return this.request<TranscriptionResult>(
      "transcribe",
      {
        audio: request.audio,
        prompt: request.prompt,
        vadThreshold: this.vadThreshold,
      },
      [request.audio.buffer],
      signal,
    );
  }
  vadThreshold = 0.35;
  private terminate(reason: string) {
    this.worker?.terminate();
    this.worker = undefined;
    for (const p of this.pending.values()) p.reject(Error(reason));
    this.pending.clear();
  }
  async dispose() {
    const worker = this.worker;
    if (!worker) return;
    if (!this.pending.size)
      await Promise.race([
        this.request("dispose", {}),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]).catch(() => {});
    this.terminate("Speech worker disposed");
  }
}
