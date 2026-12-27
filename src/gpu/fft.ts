import code from "./fft.wgsl?raw";
import { Buffers } from "./compute";
import { type Hardware } from "./runtime";

export type Transform = "display" | "search" | "meteor";
export async function fftKernel(hw: Hardware, kind: Transform) {
  const pool = new Buffers(hw);
  const d = hw.device;
  const mode = { display: 0, search: 1, meteor: 2 }[kind];
  const n = [8192, 2048, 32768][mode],
    max = [1, 64, 2][mode];
  const rb = Math.ceil(Math.log2(n) / 2),
    cb = Math.log2(n) - rb;
  const r = 2 ** rb,
    c = 2 ** cb;
  const module = d.createShaderModule({ code });
  const constants = { N: n, R: r, C: c, RB: rb, CB: cb, MODE: mode };
  try {
    const [avg, rows, cols] = await Promise.all(
      ["average", "rows", "cols"].map((fn) =>
        pool.kernel(module, fn, constants),
      ),
    );
    const table = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      const a = (-2 * Math.PI * k) / n;
      table.set(
        [
          Math.cos(a),
          Math.sin(a),
          0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (n - 1)),
        ],
        4 * k,
      );
    }
    const input = pool.buffer(n * (mode === 2 ? 8 : 2 * max)),
      factors = pool.upload(table);
    const means = pool.buffer(max * 8),
      stage = pool.buffer(max * n * 8),
      result = pool.buffer(max * n * 4);
    const meanGroup = pool.bind(avg, { 0: input, 2: means });
    const rowGroup = pool.bind(rows, {
      0: input,
      1: factors,
      2: means,
      3: stage,
    });
    const colGroup = pool.bind(cols, { 1: factors, 3: stage, 4: result });
    return {
      dispose: () => pool.dispose(),
      async run(data: Uint8Array | Float32Array) {
        hw.check();
        const batch = mode === 2 ? 2 : data.byteLength / (2 * n);
        if (
          !Number.isInteger(batch) ||
          batch < 1 ||
          batch > max ||
          (mode === 2 && data.byteLength !== 8 * n)
        )
          throw Error("Unexpected FFT input size");
        d.queue.writeBuffer(
          input,
          0,
          data as Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>,
        );
        const encoder = d.createCommandEncoder();
        if (mode !== 1) pool.dispatch(encoder, avg, meanGroup, 1, batch);
        pool.dispatch(encoder, rows, rowGroup, c, batch);
        pool.dispatch(encoder, cols, colGroup, r, batch);
        return pool.read(encoder, result, n * batch);
      },
    };
  } catch (e) {
    pool.dispose();
    throw e;
  }
}
