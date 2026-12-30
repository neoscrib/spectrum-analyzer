import {
  recordingRate,
  recordingStride,
  MEMORY_LIMIT,
  QUEUE_LIMIT,
  captureMetadata,
  type CaptureInfo,
  type RecordingSink,
  type RecordingState
} from "./model";
import {PCM_BYTES, WAV_LIMIT, wavHeader} from "./wav";
import {OPUS_BYTES} from "./opus";

/** Owns every input buffer. Writes are serialized, never awaited by RF/DSP.
 * Queue overflow ends at a contiguous prefix; no skip-and-resume behavior. */
export class CaptureRecorder {
  state: RecordingState;
  private queue: Uint8Array[] = [];
  private draining = false;
  private closed?: Promise<void>;
  private finishResolve?: () => void;
  private lastNotify = 0;
  private first = true;
  private maxBytes: number;
  constructor(
    private sink: RecordingSink,
    info: CaptureInfo,
    seconds: number,
    private changed: (state: RecordingState) => void,
    private limits = {memory: MEMORY_LIMIT, queue: QUEUE_LIMIT}
  ) {
    if (
      !Number.isFinite(seconds) ||
      seconds < 0 ||
      seconds > (info.audio ? 21600 : 3600)
    ) {
      throw Error(
        "Choose up to 6 hours for audio or 1 hour for IQ. Use 0 to record until stopped."
      );
    }
    this.maxBytes = seconds
      ? Math.floor(seconds * recordingRate(info)) * recordingStride(info)
      : Infinity;
    this.state = {
      phase: "recording",
      mode: sink.mode,
      info: structuredClone(info),
      bytes: 0,
      written: 0,
      queued: 0,
      reason: "",
      dataSaved: false,
      metadataSaved: false
    };
  }
  push(buffer: ArrayBuffer): void {
    if (this.state.phase !== "recording") {
      return;
    }
    const stride = recordingStride(this.state.info!);
    if (buffer.byteLength % stride) {
      void this.finish(
        this.state.info?.audio
          ? "Incomplete audio frame"
          : "Invalid incomplete IQ pair"
      );
      return;
    }
    const capacity =
      this.sink.mode === "download"
        ? this.limits.memory
        : (this.sink.capacity ?? Infinity);
    const memory = this.state.info?.opus
      ? Math.max(0, ((capacity - 1024) * PCM_BYTES) / OPUS_BYTES)
      : Math.min(this.state.info?.audio ? WAV_LIMIT : Infinity, capacity);
    const available = Math.max(
      0,
      Math.min(this.maxBytes, memory) - this.state.bytes
    );
    const count =
      Math.floor(Math.min(buffer.byteLength, available) / stride) * stride;
    if (this.state.queued + count > this.limits.queue) {
      void this.finish(
        "Storage could not keep up; saved the contiguous prefix"
      );
      return;
    }
    if (count) {
      if (this.first) {
        this.first = false;
        this.state.info!.startedAt = new Date().toISOString();
      }
      // A view retains the transferred source buffer until its write completes.
      this.queue.push(new Uint8Array(buffer, 0, count));
      this.state.bytes += count;
      this.state.queued += count;
      void this.drain();
    }
    if (this.state.bytes + stride > Math.min(this.maxBytes, memory)) {
      const capacityMessage = () => {
        if (memory <= this.maxBytes) {
          if (memory === WAV_LIMIT) {
            return "WAV size limit reached";
          }
          if (this.sink.mode === "library") {
            return "Estimated library space limit reached";
          }
          return "Download memory limit reached";
        }
        return "Requested duration reached";
      };
      void this.finish(capacityMessage());
    } else {
      this.notify();
    }
  }
  finish(reason: string): Promise<void> {
    if (this.closed) {
      return this.closed;
    }
    this.closed = new Promise<void>((resolve) => {
      this.finishResolve = resolve;
    });
    this.state.phase = "saving";
    this.state.reason = reason;
    this.notify(true);
    void this.drain();
    return this.closed;
  }
  private notify(force = false) {
    if (!force && performance.now() - this.lastNotify < 200) {
      return;
    }
    this.lastNotify = performance.now();
    this.changed({
      ...this.state,
      info: this.state.info ? structuredClone(this.state.info) : undefined
    });
  }
  private async drain() {
    if (this.draining) {
      return;
    }
    this.draining = true;
    try {
      while (this.queue.length) {
        const data = this.queue.shift()!;
        await this.sink.write(data);
        this.state.written += data.byteLength;
        this.state.queued -= data.byteLength;
        this.notify();
      }
      if (this.state.phase === "saving") {
        const audio = this.state.info!.audio;
        if (audio && !this.state.written) {
          throw Error("No audio samples were received.");
        }
        this.state.blob = await this.sink.close(
          audio && !this.state.info?.opus
            ? wavHeader(this.state.written)
            : undefined
        );
        this.state.dataSaved = true;
        this.state.metadata = audio
          ? undefined
          : captureMetadata(
              this.state.info!,
              this.state.written,
              this.state.reason
            );
        try {
          if (!audio || this.sink.mode === "library") {
            const warning = await this.sink.saveMetadata(
              this.state.metadata ?? "",
              this.state.info!,
              this.state.written
            );
            if (warning) {
              this.state.reason += " · " + warning;
            }
          }
          this.state.metadataSaved = !audio && this.sink.mode !== "download";
          this.state.phase = "complete";
        } catch (error) {
          if (this.sink.mode === "library") {
            this.state.dataSaved = false;
            throw error;
          }
          this.state.phase = "error";
          this.state.reason = `IQ saved, but metadata could not be saved. Download the metadata below. ${error instanceof Error ? error.message : String(error)}`;
        }
        this.notify(true);
        this.finishResolve?.();
      }
    } catch (error) {
      this.queue = [];
      this.state.queued = 0;
      this.state.phase = "error";
      this.state.reason =
        (this.sink.mode === "library"
          ? "Recording was not added to the library. "
          : "Recording could not be saved. The file may be incomplete. ") +
        (error instanceof Error ? error.message : String(error));
      try {
        await this.sink.abort();
      } catch {}
      // If a write failed before finish(), retain a resolved terminal promise.
      this.closed ??= Promise.resolve();
      this.notify(true);
      this.finishResolve?.();
    } finally {
      this.draining = false;
    }
  }
}
