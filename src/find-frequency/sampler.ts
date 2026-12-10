import { fft } from "../dsp/fft";
import { iqStride, iqValue } from "../meteor/input";
import type { IqFormat } from "../meteor/model";
import {
  SEARCH_FFT,
  type SearchCommand,
  type SearchDwell,
  type SearchUpdate,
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
    { length: SEARCH_FFT },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SEARCH_FFT - 1)),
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
    readonly format: IqFormat = "cu8",
  ) {
    this.skip = Math.ceil(0.12 * sampleRate);
    this.reaction = Math.ceil(command.reactionSeconds * sampleRate);
    this.targetFrames = Math.max(
      1,
      Math.ceil((command.seconds * sampleRate) / SEARCH_FFT),
    );
  }
  push(iq: Uint8Array): SearchUpdate | undefined {
    if (this.done) return;
    let start = 0,
      count = iq.length / iqStride(this.format);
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
            ? (iq[2 * n] - 127.5) / 127.5
            : iqValue(iq, view, 2 * n, this.format),
        b =
          this.format === "cu8"
            ? (iq[2 * n + 1] - 127.5) / 127.5
            : iqValue(iq, view, 2 * n + 1, this.format);
      this.clipped +=
        Number(a <= -1 || a >= (this.format === "cs16" ? 32767 / 32768 : 1)) +
        Number(b <= -1 || b >= (this.format === "cs16" ? 32767 / 32768 : 1));
      const w = this.window[this.position];
      this.re[this.position] = a * w;
      this.im[this.position] = b * w;
      if (++this.position !== SEARCH_FFT) continue;
      this.position = 0;
      fft(this.re, this.im);
      // Robust instantaneous noise estimate, independent of signal occupancy at
      // a particular frequency. Baseline stores both power and peak occupancy.
      for (let j = 0; j < 64; j++) {
        const k = 1 + j * 31;
        this.noise[j] =
          (this.re[k] ** 2 + this.im[k] ** 2) / (SEARCH_FFT * 0.5) ** 2;
      }
      this.noise.sort();
      const threshold = Math.max(this.noise[32] * 10, 1e-9);
      for (let i = 0; i < SEARCH_FFT; i++) {
        const k = (i + SEARCH_FFT / 2) % SEARCH_FFT;
        const p = (this.re[k] ** 2 + this.im[k] ** 2) / (SEARCH_FFT * 0.5) ** 2;
        this.sum[i] += p;
        this.peak[i] = Math.max(this.peak[i], p);
        if (p > threshold) this.hits[i]++;
      }
      if (++this.frames >= this.targetFrames) {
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
          clipping: (100 * this.clipped) / (this.frames * SEARCH_FFT * 2),
        };
        return { id: this.command.id, settled: true, result };
      }
    }
    return settled ? { id: this.command.id, settled: true } : undefined;
  }
}
