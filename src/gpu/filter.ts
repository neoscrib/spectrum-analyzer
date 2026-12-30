import code from "./filter.wgsl?raw";
import {Buffers} from "./compute";
import type {Hardware} from "./runtime";

export type FilterKernelResult = {
  dispose: () => void;
  run(
    iq: Uint8Array,
    first: number,
    tail: Uint8Array
  ): Promise<Float32Array<ArrayBuffer>[]>;
};

const rate = 2400000;
const block = 131072;
export const filterKernel = async (
  hw: Hardware,
  offsets: number[],
  weights: Float32Array,
  step: number
): Promise<FilterKernelResult> => {
  const pool = new Buffers(hw);
  const d = hw.device;
  const taps = weights.length;
  const length = taps - 1;
  const module = d.createShaderModule({code});
  const pipe = await pool.kernel(module, "main", {STEP: step, TAPS: taps});
  const coeff = mixerWeights(offsets, weights);
  const data = new Uint8Array((block + length) * 2);
  const cfg = new Uint32Array(offsets.length * 2 + 3);
  const input = pool.buffer(data.byteLength);
  const table = pool.upload(coeff);
  const params = pool.buffer(cfg.byteLength);
  const out = pool.buffer(8 * offsets.length * Math.ceil(block / step));
  const group = pool.bind(pipe, {0: input, 1: table, 2: params, 3: out});
  return {
    dispose: () => pool.dispose(),
    async run(iq: Uint8Array, first: number, tail: Uint8Array) {
      hw.check();
      if (iq.length > 2 * block) {
        throw Error("Channel block exceeds GPU capacity");
      }
      const count = Math.floor((iq.length / 2 + (first % step)) / step);
      if (!count) {
        return offsets.map(() => new Float32Array());
      }
      cfg[0] = step - 1 - (first % step);
      cfg[1] = Math.max(0, length - first);
      cfg[2] = count;
      for (const [j, offset] of offsets.entries()) {
        cfg[3 + 2 * j] = Math.round(
          ((-offset * ((first % rate) - length + cfg[0])) / rate) * 2 ** 32
        );
        cfg[4 + 2 * j] = Math.round(((-offset * step) / rate) * 2 ** 32);
      }
      data.set(tail.subarray(-2 * length));
      data.set(iq, 2 * length);
      d.queue.writeBuffer(
        input,
        0,
        data,
        0,
        Math.ceil((iq.length + 2 * length) / 4) * 4
      );
      d.queue.writeBuffer(params, 0, cfg);
      const encoder = d.createCommandEncoder();
      pool.dispatch(encoder, pipe, group, count, offsets.length);
      const buffer = await pool.read(encoder, out, 2 * count * offsets.length);
      return offsets.map((_, i) =>
        buffer.subarray(i * count * 2, (i + 1) * count * 2)
      );
    }
  };
};

export const mixerWeights = (
  offsets: number[],
  weights: Float32Array
): Float32Array<ArrayBuffer> => {
  const taps = weights.length;
  const coeff = new Float32Array(offsets.length * taps * 2);
  offsets.forEach((hz, j) => {
    weights.forEach((v, i) => {
      const phase = (-2 * Math.PI * hz * i) / rate;
      coeff[(j * taps + i) * 2] = v * Math.cos(phase);
      coeff[(j * taps + i) * 2 + 1] = v * Math.sin(phase);
    });
  });
  return coeff;
};
