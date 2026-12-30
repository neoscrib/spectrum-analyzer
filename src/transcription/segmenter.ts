import type {
  TranscriptionConfig,
  TranscriptionRequest,
  SpeechReceiver,
  Transmission
} from "./types";

export class PreRoll {
  private data: Float32Array;
  private count = 0;
  private at = 0;
  constructor(size: number) {
    this.data = new Float32Array(size);
  }
  push(value: number): void {
    if (!this.data.length) {
      return;
    }
    this.data[this.at] = value;
    this.at = (this.at + 1) % this.data.length;
    this.count = Math.min(this.count + 1, this.data.length);
  }
  snapshot(): Float32Array<ArrayBuffer> {
    return Float32Array.from(
      {length: this.count},
      (_, i) =>
        this.data[
          (this.at - this.count + i + this.data.length) % this.data.length
        ]!
    );
  }
}
export type SegmentEvent =
  | {type: "started"; transmission: Transmission}
  | {type: "ended"; transmission: Transmission; discarded: boolean}
  | {type: "segment"; request: TranscriptionRequest};
/** Runs only in the audio preparation worker. RF gate takes priority over the
 * energy gate; optional neural VAD runs separately before expensive inference. */
export class TransmissionSegmenter {
  private pre: PreRoll;
  private audio: Float32Array;
  private used = 0;
  private clock = 0;
  private initialized = false;
  private lastActive = 0;
  private activity = 0;
  private tx: Transmission | undefined;
  private chunk = 0;
  private overlap = 0;
  private frame: number[] = [];
  constructor(
    private config: TranscriptionConfig,
    private receiver: SpeechReceiver,
    private referenceMs: number,
    private emit: (e: SegmentEvent) => void
  ) {
    this.pre = new PreRoll(Math.round(config.preRollMs * 16));
    this.audio = new Float32Array(Math.round(config.maxMs * 16));
  }
  setReceiver(receiver: SpeechReceiver): void {
    // Snapshot at gate-open, rather than retaining the first idle packet's RF
    // level/alias. An already-open transmission keeps its original metadata.
    this.receiver = receiver;
  }
  push(samples: Float32Array, startSeconds: number, gate?: boolean): void {
    if (!this.initialized) {
      this.clock = Math.round(startSeconds * 16000);
      this.initialized = true;
    }
    // Packet boundaries need not align to the 10 ms decision interval.
    for (const value of samples) {
      this.frame.push(value);
      if (this.frame.length === 160) {
        const frame = this.frame;
        this.frame = [];
        this.processFrame(frame, gate);
      }
    }
  }
  private processFrame(frame: number[], gate?: boolean) {
    const rms = Math.sqrt(frame.reduce((s, v) => s + v * v, 0) / frame.length);
    const active = gate ?? rms >= 10 ** (this.config.energyDbfs / 20);
    if (active && !this.tx) {
      const pre = this.pre.snapshot();
      this.audio.set(pre);
      this.used = pre.length;
      const start = this.referenceMs + (this.clock - pre.length) / 16;
      this.tx = {
        id: crypto.randomUUID(),
        receiver: structuredClone(this.receiver),
        startedAt: start,
        endedAt: start,
        durationMs: 0
      };
      this.chunk = 0;
      this.overlap = 0;
      this.activity = 0;
      this.emit({type: "started", transmission: {...this.tx}});
    }
    for (const value of frame) {
      this.clock++;
      if (active) {
        this.lastActive = this.clock;
        this.activity++;
      }
      if (this.tx) {
        this.audio[this.used++] = value;
        if (this.used === this.audio.length) {
          this.split();
        }
      }
      this.pre.push(value);
    }
    if (
      this.tx &&
      !active &&
      this.clock - this.lastActive >=
        (this.config.postRollMs + this.config.hangMs) * 16
    ) {
      this.finish("squelch closed");
    }
  }
  private send(reason: string) {
    if (
      !this.tx ||
      this.activity < this.config.minMs * 16 ||
      (this.chunk > 0 && this.used <= this.overlap * 16)
    ) {
      return;
    }
    const endedAt = this.referenceMs + this.clock / 16;
    const request: TranscriptionRequest = {
      ...this.tx,
      endedAt,
      durationMs: endedAt - this.tx.startedAt,
      endReason: reason,
      audioStartedAt: endedAt - this.used / 16,
      chunk: this.chunk++,
      overlapMs: this.overlap,
      audio: this.audio.slice(0, this.used),
      prompt:
        this.config.receivers[this.receiver.id]?.prompt ?? this.config.prompt
    };
    this.emit({type: "segment", request});
  }
  private split() {
    this.send("maximum segment duration");
    const overlap = Math.round(this.config.overlapMs * 16);
    this.audio.copyWithin(0, this.used - overlap, this.used);
    this.used = overlap;
    this.overlap = this.config.overlapMs;
  }
  finish(reason: string): void {
    if (this.frame.length) {
      const frame = this.frame;
      this.frame = [];
      this.processFrame(frame, false);
    }
    if (!this.tx) {
      return;
    }
    this.send(reason);
    const endedAt = this.referenceMs + this.clock / 16;
    this.emit({
      type: "ended",
      transmission: {
        ...this.tx,
        endedAt,
        durationMs: endedAt - this.tx.startedAt,
        endReason: reason
      },
      discarded: this.activity < this.config.minMs * 16
    });
    this.tx = undefined;
    this.used = 0;
    this.activity = 0;
    this.chunk = 0;
    this.overlap = 0;
  }
}
