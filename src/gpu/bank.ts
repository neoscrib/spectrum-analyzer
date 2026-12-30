import type * as filterModule from "./filter";
import {Trial} from "./trial";
import type {Acceleration} from "./runtime";

interface Channel {
  resume(first: number, tail: Uint8Array): void;
  process(iq: Uint8Array): Float32Array;
  process_filtered?(iq: Float32Array): Float32Array;
}

/** Three 25-sample boxcars are the impulse response of NFM's CIC decimator. */
export const cicTaps = (): Float32Array<ArrayBuffer> => {
  const out = new Float32Array(73);
  for (let i = 0; i < 25; i++) {
    for (let j = 0; j < 25; j++) {
      for (let k = 0; k < 25; k++) {
        out[i + j + k]!++;
      }
    }
  }
  return out.map((x) => x / 15625);
};

/** One bank per tuning revision. Only the mixer/decimator changes backend.
 * Preserve native discriminator, squelch, voice and protocol state. */
export class ChannelBank {
  private trial: Trial<Awaited<ReturnType<typeof filterModule.filterKernel>>>;
  private tail: Uint8Array;
  private samples = 0;
  private gpuActive = false;
  constructor(
    mode: Acceleration,
    label: string,
    private channels: Channel[],
    offsets: number[],
    weights: Float32Array,
    step: number
  ) {
    this.tail = new Uint8Array((weights.length - 1 + step) * 2);
    this.trial = new Trial(
      mode,
      label + " · " + offsets.length + " channels",
      async (hw) =>
        (await import("./filter")).filterKernel(hw, offsets, weights, step)
    );
  }
  resume(): void {
    if (!this.gpuActive) {
      return;
    }
    this.gpuActive = false;
    const length = Math.min(this.samples, this.tail.length / 2);
    for (const channel of this.channels) {
      channel.resume(
        (this.samples - length) % 2400000,
        this.tail.subarray(this.tail.length - 2 * length)
      );
    }
  }
  async run(iq: Uint8Array): Promise<Float32Array<ArrayBufferLike>[]> {
    const start = performance.now();
    const gpu = this.trial.ready;
    let baseband: Float32Array[] | undefined;
    if (gpu) {
      try {
        baseband = await gpu.run(iq, this.samples, this.tail);
      } catch (e) {
        this.trial.fail(e);
      }
    }
    if (!baseband) {
      this.resume();
    }
    const out = baseband
      ? baseband.map(
          (block, i) => this.channels.at(i)!.process_filtered?.(block) ?? block
        )
      : this.channels.map((c) => c.process(iq));
    this.gpuActive = !!baseband;
    this.trial.record(baseband ? "gpu" : "cpu", start);
    if (this.gpuActive || this.trial.available) {
      const end = iq.subarray(-this.tail.length);
      this.tail.copyWithin(0, end.length);
      this.tail.set(end, this.tail.length - end.length);
    }
    this.samples += iq.length / 2;
    return out;
  }
  dispose(): void {
    this.trial.dispose();
  }
}
