import code from "./fft.wgsl?raw";
import {Buffers} from "./compute";
import {type Hardware} from "./runtime";

export type Transform = "display" | "search" | "meteor";
export const fftKernel = async (
  hw: Hardware,
  kind: Transform
): Promise<{
  dispose: () => void;
  run(data: Uint8Array | Float32Array): Promise<Float32Array<ArrayBuffer>>;
}> => {
  const {pool, encode, result, n} = await prepare(hw, kind);
  return {
    dispose: () => pool.dispose(),
    async run(data: Uint8Array | Float32Array) {
      const {encoder, batch} = encode(data);
      return pool.read(encoder, result, n * batch);
    }
  };
};

/** Keep the running mean on the GPU. Only read the visible one-sided
 * power bins once per batch, also giving the CPU a fallback checkpoint. */
export const multiplexKernel = async (
  hw: Hardware,
  size: number,
  windows: number,
  alpha: number,
  history: Float64Array
): Promise<{
  dispose: () => void;
  run(samples: Float32Array): Promise<Float32Array<ArrayBuffer>>;
}> => {
  const {pool, module, encode, result} = await prepare(
    hw,
    "multiplex",
    size,
    windows
  );
  try {
    const integrate = await pool.kernel(module, "integrate", {
      N: size,
      WINDOWS: windows,
      ALPHA: alpha
    });
    const power = pool.buffer(history.length * 4);
    const group = pool.bind(integrate, {4: result, 5: power});
    let seeded = false;
    return {
      dispose: () => pool.dispose(),
      async run(samples: Float32Array) {
        if (samples.length !== size * windows) {
          throw Error("Incomplete multiplex batch");
        }
        // CPU warmup continues during compilation. Seed at first use.
        if (!seeded) {
          hw.device.queue.writeBuffer(power, 0, Float32Array.from(history));
          seeded = true;
        }
        const {encoder} = encode(samples);
        pool.dispatch(
          encoder,
          integrate,
          group,
          Math.ceil(history.length / 128)
        );
        return pool.read(encoder, power, history.length);
      }
    };
  } catch (e) {
    pool.dispose();
    throw e;
  }
};

async function prepare(
  hw: Hardware,
  kind: Transform | "multiplex",
  size = 4096,
  windows = 1
) {
  const pool = new Buffers(hw);
  const d = hw.device;
  const {mode, n, max, rb, cb, r, c} = transformShape(kind, size, windows);
  const module = d.createShaderModule({code});
  const constants = {N: n, R: r, C: c, RB: rb, CB: cb, MODE: mode};
  try {
    const [avg, rows, cols] = await Promise.all([
      pool.kernel(module, "average", constants),
      pool.kernel(module, "rows", constants),
      pool.kernel(module, "cols", constants)
    ]);
    const table = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      const a = (-2 * Math.PI * k) / n;
      table.set(
        [
          Math.cos(a),
          Math.sin(a),
          0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (n - 1))
        ],
        4 * k
      );
    }
    const frameBytes = n * (kind === "multiplex" ? 4 : 2);
    const input = pool.buffer(mode === 2 ? 8 * n : frameBytes * max);
    const factors = pool.upload(table);
    const means = pool.buffer(max * 8);
    const stage = pool.buffer(max * n * 8);
    const result = pool.buffer(max * n * 4);
    const meanGroup = pool.bind(avg, {0: input, 2: means});
    const rowGroup = pool.bind(rows, {
      0: input,
      1: factors,
      2: means,
      3: stage
    });
    const colGroup = pool.bind(cols, {1: factors, 3: stage, 4: result});
    return {
      pool,
      module,
      result,
      n,
      encode: (data: Uint8Array | Float32Array) => {
        hw.check();
        const batch = mode === 2 ? 2 : data.byteLength / frameBytes;
        if (
          !Number.isInteger(batch) ||
          batch < 1 ||
          batch > max ||
          (mode === 2 && data.byteLength !== 8 * n)
        ) {
          throw Error("Unexpected FFT input size");
        }
        d.queue.writeBuffer(
          input,
          0,
          data as Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>
        );
        const encoder = d.createCommandEncoder();
        if (mode !== 1) {
          pool.dispatch(encoder, avg, meanGroup, 1, batch);
        }
        pool.dispatch(encoder, rows, rowGroup, c, batch);
        pool.dispatch(encoder, cols, colGroup, r, batch);
        return {encoder, batch};
      }
    };
  } catch (e) {
    pool.dispose();
    throw e;
  }
}

export const transformShape = (
  kind: Transform | "multiplex",
  size = 4096,
  windows = 1
): {
  mode: number;
  n: number;
  max: number;
  rb: number;
  cb: number;
  r: number;
  c: number;
} => {
  const {
    [kind]: {mode, n, max}
  } = {
    display: {mode: 0, n: 8192, max: 1},
    search: {mode: 1, n: 2048, max: 64},
    meteor: {mode: 2, n: 32768, max: 2},
    multiplex: {mode: 3, n: size, max: windows}
  };
  if (
    !Number.isInteger(Math.log2(n)) ||
    n < 2 ||
    !Number.isSafeInteger(max) ||
    max < 1
  ) {
    throw Error("Invalid GPU FFT dimensions");
  }
  const rb = Math.ceil(Math.log2(n) / 2);
  const cb = Math.log2(n) - rb;
  const r = 2 ** rb;
  const c = 2 ** cb;
  return {mode, n, max, rb, cb, r, c};
};
