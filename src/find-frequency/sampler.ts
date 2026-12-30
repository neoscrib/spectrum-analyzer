import type {TransformTrial} from "../gpu/trial";
import {fft} from "../dsp/fft";
import {iqStride, iqValue} from "../meteor/input";
import type {IqFormat} from "../meteor/model";
import {
  SEARCH_FFT,
  type SearchCommand,
  type SearchDwell,
  type SearchUpdate
} from "./model";

/** Consecutive short FFTs retain brief bursts. Runs only in the capture worker
 * during a requested dwell; state/partial FFTs never cross a tuning revision. */
export class SearchSampler {
  private skip: number;
  private reaction: number;
  private position = 0;
  private frames = 0;
  private clipped = 0;
  private publishedSettled = false;
  private done = false;
  private re = new Float64Array(SEARCH_FFT);
  private im = new Float64Array(SEARCH_FFT);
  private window = Float64Array.from(
    {length: SEARCH_FFT},
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SEARCH_FFT - 1))
  );
  private sum = new Float32Array(SEARCH_FFT);
  private peak = new Float32Array(SEARCH_FFT);
  private hits = new Uint32Array(SEARCH_FFT);
  private noise = new Float64Array(64);
  readonly targetFrames: number;
  constructor(
    readonly command: SearchCommand,
    readonly center: number,
    readonly sampleRate: number,
    readonly format: IqFormat = "cu8"
  ) {
    this.skip = Math.ceil(0.12 * sampleRate);
    this.reaction = Math.ceil(command.reactionSeconds * sampleRate);
    this.targetFrames = Math.max(
      1,
      Math.ceil((command.seconds * sampleRate) / SEARCH_FFT)
    );
  }
  // Only complete, settled CU8 frames enter the GPU. Commit counters after
  // readback succeeds, so a lost device can retry the identical samples.
  async pushAsync(
    iq: Uint8Array,
    trial: TransformTrial
  ): Promise<SearchUpdate | undefined> {
    if (this.done || this.format !== "cu8" || !trial.available) {
      return this.push(iq);
    }
    const partial = this.position ? SEARCH_FFT - this.position : 0;
    const prefix = 2 * (this.skip + this.reaction + partial);
    if (prefix >= iq.length) {
      return this.push(iq);
    }
    const initial = this.push(iq.subarray(0, prefix));
    if (this.done) {
      return initial;
    }
    let pos = prefix;
    const bytes = 2 * SEARCH_FFT;
    while (iq.length - pos >= bytes) {
      const count = Math.min(
        64,
        Math.floor((iq.length - pos) / bytes),
        this.targetFrames - this.frames
      );
      const block = iq.subarray(pos, pos + count * bytes);
      const start = performance.now();
      const gpu = trial.ready;
      if (!gpu) {
        const result = this.push(block);
        if (count >= 8) {
          trial.record("cpu", start);
        }
        if (result) {
          return result;
        }
      } else {
        let power: Float32Array;
        try {
          power = await gpu.run(block);
        } catch (e) {
          trial.fail(e);
          return this.push(iq.subarray(pos)) ?? initial;
        }
        for (const v of block) {
          if (v === 0 || v === 255) {
            this.clipped++;
          }
        }
        for (let j = 0; j < count; j++) {
          const offset = j * SEARCH_FFT;
          /* oxlint-disable security/detect-object-injection -- GPU results are indexed by FFT bin and noise sample number. */
          for (let k = 0; k < 64; k++) {
            this.noise[k] =
              power[offset + ((1 + k * 31 + SEARCH_FFT / 2) % SEARCH_FFT)]!;
          }
          this.noise.sort();
          const threshold = Math.max(this.noise[32]! * 10, 1e-9);
          for (let k = 0; k < SEARCH_FFT; k++) {
            const p = power[offset + k]!;
            this.sum[k]! += p;
            this.peak[k] = Math.max(this.peak[k]!, p);
            if (p > threshold) {
              this.hits[k]!++;
            }
          }
          /* oxlint-enable security/detect-object-injection */
        }
        trial.record("gpu", start);
        this.frames += count;
        if (this.frames === this.targetFrames) {
          return this.finish();
        }
      }
      pos += block.length;
    }
    return this.push(iq.subarray(pos)) ?? initial;
  }
  private finish(): SearchUpdate {
    this.done = true;
    const result: SearchDwell = {
      center: this.center,
      sampleRate: this.sampleRate,
      usableRate: this.command.usableRate,
      frames: this.frames,
      seconds: (this.frames * SEARCH_FFT) / this.sampleRate,
      mean: this.sum.map((p) => p / this.frames),
      peak: this.peak,
      hits: this.hits,
      clipping: (100 * this.clipped) / (this.frames * SEARCH_FFT * 2)
    };
    return {id: this.command.id, settled: true, result};
  }
  push(iq: Uint8Array): SearchUpdate | undefined {
    if (this.done) {
      return;
    }
    let start = 0;
    let count = iq.length / iqStride(this.format);
    const view = new DataView(iq.buffer, iq.byteOffset, iq.byteLength);
    if (this.skip) {
      const n = Math.min(count, this.skip);
      start += n;
      this.skip -= n;
    }
    let settled = false;
    if (!this.skip && !this.publishedSettled) {
      settled = true;
      this.publishedSettled = true;
    }
    if (!this.skip && this.reaction) {
      const n = Math.min(count - start, this.reaction);
      start += n;
      this.reaction -= n;
    }
    for (let n = start; n < count; n++) {
      const a =
        this.format === "cu8"
          ? (iq[2 * n]! - 127.5) / 127.5
          : iqValue(view, 2 * n, this.format);
      const b =
        this.format === "cu8"
          ? (iq[2 * n + 1]! - 127.5) / 127.5
          : iqValue(view, 2 * n + 1, this.format);
      this.clipped +=
        Number(a <= -1 || a >= (this.format === "cs16" ? 32767 / 32768 : 1)) +
        Number(b <= -1 || b >= (this.format === "cs16" ? 32767 / 32768 : 1));
      const w = this.window[this.position]!;
      this.re[this.position] = a * w;
      this.im[this.position] = b * w;
      if (++this.position !== SEARCH_FFT) {
        continue;
      }
      this.position = 0;
      fft(this.re, this.im);
      // Robust instantaneous noise estimate, independent of signal occupancy at
      // a particular frequency. Baseline stores both power and peak occupancy.
      /* oxlint-disable security/detect-object-injection -- Noise samples and FFT bins use fixed numeric offsets. */
      for (let j = 0; j < 64; j++) {
        const k = 1 + j * 31;
        this.noise[j] =
          (this.re[k]! ** 2 + this.im[k]! ** 2) / (SEARCH_FFT * 0.5) ** 2;
      }
      this.noise.sort();
      const threshold = Math.max(this.noise[32]! * 10, 1e-9);
      for (let i = 0; i < SEARCH_FFT; i++) {
        const k = (i + SEARCH_FFT / 2) % SEARCH_FFT;
        const p =
          (this.re[k]! ** 2 + this.im[k]! ** 2) / (SEARCH_FFT * 0.5) ** 2;
        this.sum[i]! += p;
        this.peak[i] = Math.max(this.peak[i]!, p);
        if (p > threshold) {
          this.hits[i]!++;
        }
      }
      /* oxlint-enable security/detect-object-injection */
      if (++this.frames >= this.targetFrames) {
        return this.finish();
      }
    }
    return settled ? {id: this.command.id, settled: true} : undefined;
  }
}
