/** Streaming 16 kHz mono windowed-sinc resampler. 95 taps provide an anti-alias
 * low pass before rate conversion; no AudioContext or playback gain is involved.
 * Delay is fixed at 47 input samples and included in the sample-clock mapping. */
export class SpeechResampler {
  private ring = new Float32Array(96);
  private seen = 0;
  private next = 0;
  private phases: Float64Array[];
  constructor(
    readonly rate: number,
    readonly channels: 1 | 2
  ) {
    if (!Number.isInteger(rate) || rate < 8000 || rate > 96000) {
      throw Error("Speech PCM must be 8–96 kHz.");
    }
    this.phases = Array.from({length: 256}, (_, phase) => {
      const cutoff = Math.min(7200, rate * 0.44) / rate;
      const taps = Float64Array.from({length: 95}, (_, i) => {
        const x = i - 47 - phase / 256;
        return (
          (Math.abs(x) < 1e-9
            ? 2 * cutoff
            : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x)) *
          (0.42 -
            0.5 * Math.cos((2 * Math.PI * i) / 94) +
            0.08 * Math.cos((4 * Math.PI * i) / 94))
        );
      });
      const sum = taps.reduce((s, v) => s + v, 0);
      return taps.map((v) => v / sum);
    });
  }
  process(input: Float32Array): Float32Array {
    if (input.length % this.channels) {
      throw Error("Incomplete PCM frame.");
    }
    const out = new Float32Array(
      Math.ceil(((input.length / this.channels) * 16000) / this.rate) + 2
    );
    let at = 0;
    for (let i = 0; i < input.length; i += this.channels) {
      let value =
        // oxlint-disable-next-line security/detect-object-injection -- Frame offset in a validated mono or stereo PCM buffer.
        this.channels === 2 ? (input[i]! + input[i + 1]!) * 0.5 : input[i]!;
      if (!Number.isFinite(value)) {
        throw Error("Speech PCM contains non-finite samples.");
      }
      value = Math.max(-1, Math.min(1, value));
      this.ring[this.seen % 96] = value;
      while (this.next <= this.seen) {
        const fraction = this.seen - this.next;
        const taps = this.phases[Math.min(255, Math.round(fraction * 256))]!;
        let sum = 0;
        for (let t = 0; t < 95; t++) {
          if (this.seen >= t) {
            // oxlint-disable-next-line security/detect-object-injection -- Bounded offset into the 95-tap resampling filter.
            sum += this.ring[(this.seen - t) % 96]! * taps[t]!;
          }
        }
        out[at++] = sum;
        this.next += this.rate / 16000;
      }
      this.seen++;
    }
    return out.slice(0, at);
  }
}
