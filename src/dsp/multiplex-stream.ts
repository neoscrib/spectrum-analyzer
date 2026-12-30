import type {MultiplexSpectrum} from "../types";
import type * as fftModule from "../gpu/fft";
import {Trial} from "../gpu/trial";
import type {Acceleration} from "../gpu/runtime";
import {MultiplexAnalyzer} from "./multiplex-spectrum";
import {defaultPlots, type MultiplexOptions} from "../plot-settings";

/** Batch whole FFT windows at the requested rate in source time.
 * Never await a GPU readback on the audio path. A completed spectrum rides
 * along with the next decoder reply. */
export class MultiplexStream extends MultiplexAnalyzer {
  private readonly trial: Trial<
    Awaited<ReturnType<typeof fftModule.multiplexKernel>>
  >;
  private readonly windows: number;
  private batch: Float32Array;
  private spare: Float32Array | undefined;
  private used = 0;
  private pending: Float32Array | undefined;
  private queued: Float32Array | undefined;
  private changed = false;

  constructor(
    rate: number,
    private readonly mode: Acceleration,
    options: MultiplexOptions = defaultPlots.multiplex
  ) {
    super(rate, undefined, options.decayMs / 1000);
    this.windows = Math.max(1, Math.round(rate / (options.fps * this.fftSize)));
    this.batch = new Float32Array(this.windows * this.fftSize);
    this.trial = new Trial(mode, "WFM multiplex FFT", async (hw) =>
      (await import("../gpu/fft")).multiplexKernel(
        hw,
        this.fftSize,
        this.windows,
        this.alpha,
        this.power
      )
    );
  }

  /** The GPU specializes on batch length and EMA weight. Finish any unsaved
   * windows once on CPU before handing history and the partial window to
   * the new trial. A late readback from the old trial is ignored. */
  reconfigure(options: MultiplexOptions): MultiplexStream {
    this.flushPending();
    this.dispose();
    const complete = this.used - (this.used % this.fftSize);
    this.push(this.batch.subarray(0, complete));
    const next = new MultiplexStream(this.sampleRate, this.mode, options);
    next.power.set(this.power);
    next.averages = this.averages;
    next.process(this.batch.subarray(complete, this.used));
    return next;
  }

  process(samples: Float32Array): MultiplexSpectrum | undefined {
    for (let offset = 0; offset < samples.length;) {
      const count = Math.min(
        samples.length - offset,
        this.batch.length - this.used
      );
      this.batch.set(samples.subarray(offset, offset + count), this.used);
      this.used += count;
      offset += count;
      if (this.used === this.batch.length) {
        this.submit();
        this.used = 0;
      }
    }
    if (!this.changed) {
      return;
    }
    this.changed = false;
    return this.snapshot();
  }

  private submit(samples = this.batch) {
    // IQ may arrive in bursts, particularly at 30 fps. Allow one waiting
    // batch, then fall back instead of accumulating display latency.
    if (this.pending) {
      if (!this.queued) {
        this.queued = samples.slice();
        return;
      }
      this.recover(Error("Multiplex GPU fell behind the display rate"));
    }
    const gpu = this.trial.ready;
    const start = performance.now();
    if (!gpu) {
      this.push(samples);
      this.trial.record("cpu", start);
      this.changed = true;
      return;
    }
    // Retain these samples for recovery while filling the next batch.
    this.pending = samples;
    if (samples === this.batch) {
      this.batch = this.spare ?? new Float32Array(samples.length);
      this.spare = undefined;
    }
    void gpu.run(this.pending).then(
      (power) => {
        if (!this.pending) {
          return;
        }
        this.spare = this.pending;
        this.pending = undefined;
        this.power.set(power);
        this.averages += this.windows;
        this.changed = true;
        this.trial.record("gpu", start);
        if (this.queued) {
          const queued = this.queued;
          this.queued = undefined;
          this.submit(queued);
        }
      },
      (error) => this.recover(error)
    );
  }

  private recover(error: unknown) {
    if (!this.pending) {
      return;
    }
    this.trial.fail(error);
    this.flushPending();
    this.changed = true;
  }

  private flushPending() {
    if (this.pending) {
      this.push(this.pending);
    }
    if (this.queued) {
      this.push(this.queued);
    }
    this.pending = this.queued = undefined;
  }

  dispose(): void {
    this.pending = this.queued = undefined;
    this.trial.dispose();
  }
}
