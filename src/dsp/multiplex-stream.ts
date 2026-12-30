import { Trial } from "../gpu/trial";
import type { Acceleration } from "../gpu/runtime";
import { MultiplexAnalyzer } from "./multiplex-spectrum";

/** Batch whole FFT windows to publish at most ten times per source second.
 * Never await a GPU readback on the audio path. A completed spectrum rides
 * along with the next decoder reply. */
export class MultiplexStream extends MultiplexAnalyzer {
  private readonly trial: Trial<
    Awaited<ReturnType<typeof import("../gpu/fft").multiplexKernel>>
  >;
  private readonly windows: number;
  private batch: Float32Array;
  private spare?: Float32Array;
  private used = 0;
  private pending?: Float32Array;
  private changed = false;

  constructor(rate: number, mode: Acceleration) {
    super(rate);
    this.windows = Math.ceil(rate / (10 * this.fftSize));
    this.batch = new Float32Array(this.windows * this.fftSize);
    this.trial = new Trial(mode, "WFM multiplex FFT", async (hw) =>
      (await import("../gpu/fft")).multiplexKernel(
        hw,
        this.fftSize,
        this.windows,
        this.alpha,
        this.power,
      ),
    );
  }

  process(samples: Float32Array) {
    for (let offset = 0; offset < samples.length; ) {
      const count = Math.min(
        samples.length - offset,
        this.batch.length - this.used,
      );
      this.batch.set(samples.subarray(offset, offset + count), this.used);
      this.used += count;
      offset += count;
      if (this.used === this.batch.length) {
        this.submit();
        this.used = 0;
      }
    }
    if (!this.changed) return;
    this.changed = false;
    return this.snapshot();
  }

  private submit() {
    if (this.pending)
      this.recover(Error("Multiplex GPU missed a display interval"));
    const gpu = this.trial.ready;
    const start = performance.now();
    if (!gpu) {
      this.push(this.batch);
      this.trial.record("cpu", start);
      this.changed = true;
      return;
    }
    // Retain these samples for recovery while filling the next batch.
    this.pending = this.batch;
    this.batch = this.spare ?? new Float32Array(this.pending.length);
    this.spare = undefined;
    void gpu.run(this.pending).then(
      (power) => {
        if (!this.pending) return;
        this.spare = this.pending;
        this.pending = undefined;
        this.power.set(power);
        this.averages += this.windows;
        this.changed = true;
        this.trial.record("gpu", start);
      },
      (error) => this.recover(error),
    );
  }

  private recover(error: unknown) {
    if (!this.pending) return;
    this.trial.fail(error);
    this.push(this.pending);
    this.pending = undefined;
    this.changed = true;
  }

  dispose() {
    this.pending = undefined;
    this.trial.dispose();
  }
}
