import type {TransformTrial} from "../gpu/trial";
import {fft} from "../dsp/fft";

export type MeteorBiasCommand =
  | {action: "estimate"; enabled: boolean}
  | {action: "auto"; enabled: boolean}
  | {action: "apply"; biasHz: number};
export interface BiasEstimate {
  hz: number | null;
  confidence: "collecting" | "high" | "uncertain";
  contrastDb: number;
  spreadHz: number;
  accepted: number;
  windows: number;
  ageSeconds: number | null;
  fresh: boolean;
  reason: string;
}
export interface MeteorBiasStatus extends BiasEstimate {
  enabled: boolean;
  automatic: boolean;
  appliedHz: number;
  configuredHz: number;
  dopplerRemoved: boolean;
  replay: boolean;
  adjustments: number;
}
const N = 32768;
const AVERAGES = 16;
const median = (values: number[]) => {
  const v = values.sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)]! : 0;
};
/** Averaged fourth-power spectrum of actual pre-demodulation baseband. No PLL
 * readout enters the estimate. Buffers and the recent observation history are bounded. */
export class BiasEstimator {
  private re = new Float64Array(N);
  private im = new Float64Array(N);
  private fourthRe = new Float64Array(N);
  private fourthIm = new Float64Array(N);
  private power = new Float64Array(N);
  private rawPower = new Float64Array(N);
  private hann = Float64Array.from(
    {length: N},
    (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (N - 1))
  );
  private scratch = new Float64Array(N);
  private filled = 0;
  private averages = 0;
  private bias = NaN;
  private points: {hz: number; db: number; time: number}[] = [];
  private windows = 0;
  private accepted = 0;
  private lastGood: number | null = null;
  private reason = "Collecting signal windows";
  private validWindow = false;
  constructor(readonly sampleRate: number) {
    if (
      !Number.isFinite(sampleRate) ||
      sampleRate < 180000 ||
      sampleRate > 600000
    ) {
      throw Error("Unsupported estimator baseband sample rate.");
    }
  }
  resetWindow(): void {
    this.filled = 0;
    this.averages = 0;
    this.power.fill(0);
    this.rawPower.fill(0);
  }
  feed(iq: Float32Array, appliedBiasHz: number, endSeconds: number): boolean {
    const result = this.windowsFrom(iq, appliedBiasHz, endSeconds).next();
    if (!result.done) {
      throw Error("Unexpected asynchronous bias update");
    }
    return result.value;
  }
  async feedAsync(
    iq: Float32Array,
    appliedBiasHz: number,
    endSeconds: number,
    trial: TransformTrial
  ): Promise<boolean> {
    const frames = this.windowsFrom(iq, appliedBiasHz, endSeconds, trial);
    let result = frames.next();
    while (!result.done) {
      await result.value;
      result = frames.next();
    }
    return result.value;
  }
  private *windowsFrom(
    iq: Float32Array,
    appliedBiasHz: number,
    endSeconds: number,
    trial?: TransformTrial
  ): Generator<Promise<void>, boolean> {
    if (iq.length % 2) {
      throw Error("Incomplete estimator IQ pair.");
    }
    if (this.bias !== appliedBiasHz) {
      this.resetWindow();
      this.bias = appliedBiasHz;
    }
    let updated = false;
    for (let n = 0; n < iq.length; n += 2) {
      // oxlint-disable-next-line security/detect-object-injection -- Even sample offset in the validated IQ pairs.
      this.re[this.filled] = iq[n]!;
      this.im[this.filled] = iq[n + 1]!;
      this.filled++;
      if (this.filled === N) {
        const time = endSeconds - (iq.length - n - 2) / 2 / this.sampleRate;
        const start = performance.now();
        if (trial?.ready) {
          yield this.transformGPU(trial);
        } else {
          this.transform();
          trial?.record("cpu", start);
        }
        this.filled = 0;
        if (++this.averages === AVERAGES) {
          this.measure(time);
          this.averages = 0;
          this.power.fill(0);
          this.rawPower.fill(0);
          updated = true;
        }
      }
    }
    return updated;
  }
  private async transformGPU(trial: TransformTrial) {
    const start = performance.now();
    const data = new Float32Array(N * 2);
    /* oxlint-disable security/detect-object-injection -- The GPU consumes N complex samples and returns two sets of N bins. */
    for (let k = 0; k < N; k++) {
      data[2 * k] = this.re[k]!;
      data[2 * k + 1] = this.im[k]!;
    }
    try {
      const bins = await trial.ready!.run(data);
      for (let k = 0; k < N; k++) {
        this.rawPower[k]! += bins[k]!;
        this.power[k]! += bins[k + N]!;
      }
      /* oxlint-enable security/detect-object-injection */
      trial.record("gpu", start);
    } catch (e) {
      trial.fail(e);
      this.transform();
    }
  }
  private transform() {
    let meanI = 0;
    let meanQ = 0;
    /* oxlint-disable security/detect-object-injection -- The transform and power windows all contain N numeric samples. */
    for (let n = 0; n < N; n++) {
      meanI += this.re[n]!;
      meanQ += this.im[n]!;
    }
    meanI /= N;
    meanQ /= N;
    for (let n = 0; n < N; n++) {
      const i = this.re[n]! - meanI;
      const q = this.im[n]! - meanQ;
      const w = this.hann[n]!;
      const a = i * i - q * q;
      const b = 2 * i * q;
      this.fourthRe[n] = (a * a - b * b) * w;
      this.fourthIm[n] = 2 * a * b * w;
      this.re[n] = i * w;
      this.im[n] = q * w;
    }
    fft(this.fourthRe, this.fourthIm);
    fft(this.re, this.im);
    for (let n = 0; n < N; n++) {
      this.power[n]! += this.fourthRe[n]! ** 2 + this.fourthIm[n]! ** 2;
      this.rawPower[n]! += this.re[n]! ** 2 + this.im[n]! ** 2;
    }
    /* oxlint-enable security/detect-object-injection */
  }
  private measure(time: number) {
    this.windows++;
    this.validWindow = false;
    const radius = Math.floor(
      (Math.min(48000, this.sampleRate / 2 - 100) / this.sampleRate) * N
    );
    let peak = 0;
    let peakPower = 0;
    let used = 0;
    let total = 0;
    let rawPeak = 0;
    for (let k = -radius; k <= radius; k++) {
      const at = (k + N) % N;
      const p = this.power.at(at)!;
      this.scratch[used++] = p;
      if (p > peakPower) {
        peakPower = p;
        peak = k;
      }
    }
    this.scratch.subarray(0, used).sort();
    const noise = this.scratch[Math.floor(used / 2)]!;
    const db = 10 * Math.log10((peakPower + 1e-60) / (noise + 1e-60));
    for (const p of this.rawPower) {
      total += p;
      rawPeak = Math.max(rawPeak, p);
    }
    let cumulative = 0;
    let low = -this.sampleRate / 2;
    let high = this.sampleRate / 2;
    let found = false;
    for (let k = -N / 2; k < N / 2; k++) {
      cumulative += this.rawPower[(k + N) % N]!;
      if (!found && cumulative >= total * 0.1) {
        low = (k * this.sampleRate) / N;
        found = true;
      }
      if (cumulative >= total * 0.9) {
        high = (k * this.sampleRate) / N;
        break;
      }
    }
    const width = high - low;
    if (total < 1e-15 || !Number.isFinite(db) || db < 8) {
      this.reason = "No reliable carrier peak";
      return;
    }
    if (width < 35000 || rawPeak / total > 0.02) {
      this.reason = "Narrow signal rejected; waiting for LRPT bandwidth";
      return;
    }
    if (Math.abs(peak) >= radius - 2) {
      this.reason = "Carrier peak is outside the search margin";
      return;
    }
    const center = (peak + N) % N;
    const a = Math.log(this.power[(center - 1 + N) % N]! + 1e-60);
    const b = Math.log(this.power.at(center)! + 1e-60);
    const c = Math.log(this.power[(center + 1) % N]! + 1e-60);
    const d = a - 2 * b + c;
    const sub = d ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d))) : 0;
    const residual = ((peak + sub) * this.sampleRate) / N / 4;
    let inner = 0;
    let outer = 0;
    let innerBins = 0;
    let outerBins = 0;
    for (let k = -N / 2; k < N / 2; k++) {
      const distance = Math.abs((k * this.sampleRate) / N - residual);
      const p = this.rawPower[(k + N) % N]!;
      if (distance < 30000) {
        inner += p;
        innerBins++;
      }
      if (distance >= 65000 && distance <= 80000) {
        outer += p;
        outerBins++;
      }
    }
    if (
      !innerBins ||
      !outerBins ||
      10 *
        Math.log10((inner / innerBins + 1e-60) / (outer / outerBins + 1e-60)) <
        1.5
    ) {
      this.reason = "No LRPT-shaped signal above the background";
      return;
    }
    const hz = this.bias + residual;
    this.validWindow = true;
    this.points.push({hz, db, time});
    this.points = this.points.slice(-9);
    this.accepted++;
    this.lastGood = time;
    this.reason = "Consistent carrier measurements";
  }
  snapshot(nowSeconds: number): BiasEstimate {
    const recent = this.points.slice(-5);
    const hz = recent.length ? median(recent.map((p) => p.hz)) : null;
    const spread = recent.length
      ? Math.max(...recent.map((p) => Math.abs(p.hz - hz!)))
      : 0;
    const high = recent.length >= 3 && spread <= 60;
    const age =
      this.lastGood === null ? null : Math.max(0, nowSeconds - this.lastGood);
    const confidence = () => {
      if (high) {
        return "high";
      }
      if (recent.length >= 3) {
        return "uncertain";
      }
      return "collecting";
    };
    const estimateReason = () => {
      if (high) {
        return this.reason;
      }
      if (recent.length >= 3) {
        return "Measurements disagree; correction held";
      }
      return this.reason;
    };
    return {
      hz,
      confidence: confidence(),
      contrastDb: recent.length ? Math.min(...recent.map((p) => p.db)) : 0,
      spreadHz: spread,
      accepted: this.accepted,
      windows: this.windows,
      ageSeconds: age,
      fresh: this.validWindow && age !== null && age < 4.5,
      reason: estimateReason()
    };
  }
}
/** Initial acquisition can move coarsely; a working carrier loop receives only
 * small handoffs. Each new independent estimate can cause at most one update. */
export const automaticBiasStep = (
  estimate: BiasEstimate,
  appliedHz: number,
  trackingFrames: boolean
): number | null => {
  if (
    estimate.hz === null ||
    estimate.confidence !== "high" ||
    !estimate.fresh ||
    estimate.contrastDb < 10 ||
    estimate.spreadHz > 40
  ) {
    return null;
  }
  const delta = estimate.hz - appliedHz;
  if (Math.abs(delta) < 20) {
    return null;
  }
  return Math.round(
    appliedHz +
      Math.max(
        trackingFrames ? -100 : -12000,
        Math.min(trackingFrames ? 100 : 12000, delta)
      )
  );
};
