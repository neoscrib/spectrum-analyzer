import code from "./gps.wgsl?raw";
import {Buffers} from "./compute";
import type {Hardware} from "./runtime";
import type {GpsOptions} from "../gps/model";

export type GpsKernelResult = {
  limit: number;
  dispose: () => void;
  run(
    bin: number,
    count: number,
    values?: Float32Array
  ): Promise<Float32Array<ArrayBuffer>>;
};

const factors = (length: number): number[] => {
  if (!Number.isSafeInteger(length) || length < 1) {
    throw Error("GPS FFT requires a positive integer length");
  }
  const list: number[] = [];
  for (const base of [4, 2, 3, 5, 7]) {
    while (length % base === 0) {
      length /= base;
      list.push(base);
    }
  }
  if (length !== 1) {
    throw Error("Using native GPS FFT at this sample rate");
  }
  return list;
};
// Keep each row local to one workgroup. Each pass reads one of two
// scratch pages and writes the other, avoiding a global barrier per radix.
const passes = (n: number, size: number, axis: string) => {
  let span = 1;
  let from = 0;
  let body = "";
  for (const radix of factors(size)) {
    const next = span * radix;
    const to = 1024 - from;
    body += `workgroupBarrier();
     for(var k=id;k<${size}u;k+=W){
       let a=${from}u+(k/${next}u)*${span}u+k%${span}u;
       let phase=(k%${next}u)*${n / next}u;
       var z=scratch[a];\n`;
    for (let m = 1; m < radix; m++) {
      body += `z+=mul(scratch[a+${(m * size) / radix}u],roots[(${m}u*phase)%N]);\n`;
    }
    body += `scratch[${to}u+k]=z;}\n`;
    from = to;
    span = next;
  }
  return {
    body: body + "workgroupBarrier();",
    constant: `const ${axis}END=${from}u;\n`
  };
};
export const dimensions = (n: number): [number, number] => {
  factors(n);
  let r = Math.floor(Math.sqrt(n));
  while (n % r !== 0) {
    r--;
  }
  if (n / r > 1024) {
    throw Error("GPS FFT exceeds workgroup memory");
  }
  return [r, n / r];
};

export const gpsKernel = async (
  hw: Hardware,
  fs: number,
  config: GpsOptions
): Promise<GpsKernelResult> => {
  const cm = config.signal === "l2c";
  const n = Math.round(fs / 1000) * (cm ? 40 : 1);
  const [r, c] = dimensions(n);
  const keep = cm ? n / 2 : n;
  const dwells = config.noncoherent;
  const sets = (cm ? 25 : 1000) / config.dopplerStepHz;
  // Bound scratch and both sides of the transfer even at 8 MSPS.
  const limit = Math.min(
    config.workBudget,
    Math.max(1, Math.floor(1048576 / (n * dwells)))
  );
  const pool = new Buffers(hw);
  const device = hw.device;
  const constants = {
    R: r,
    C: c,
    W: r < 96 ? 64 : 128,
    N: n,
    KEEP: keep,
    D: dwells,
    SETS: sets
  };
  const row = passes(n, r, "R");
  const col = passes(n, c, "C");
  const shader =
    Object.entries(constants)
      .map(([name, value]) => "const " + name + "=" + value + "u;\n")
      .join("") +
    row.constant +
    col.constant +
    code.replace("// ROWS", row.body).replace("// COLS", col.body);
  const module = device.createShaderModule({code: shader});
  try {
    const [rows, cols] = await Promise.all([
      pool.kernel(module, "rows"),
      pool.kernel(module, "cols")
    ]);
    const roots = new Float32Array(2 * n);
    for (let i = 0; i < n; i++) {
      const p = (2 * Math.PI * i) / n;
      roots[2 * i] = Math.cos(p);
      roots[2 * i + 1] = Math.sin(p);
    }
    const input = pool.buffer((sets * dwells + 1) * n * 8);
    const table = pool.upload(roots);
    const temp = pool.buffer(limit * dwells * n * 8);
    const result = pool.buffer(limit * dwells * keep * 8);
    const first = pool.buffer(4);
    const a = pool.bind(rows, {0: input, 1: table, 2: temp, 4: first});
    const b = pool.bind(cols, {1: table, 2: temp, 3: result});
    return {
      limit,
      dispose: () => pool.dispose(),
      async run(bin: number, count: number, values?: Float32Array) {
        hw.check();
        if (values) {
          if (values.byteLength !== input.size) {
            throw Error("Unexpected GPS spectrum dimensions");
          }
          device.queue.writeBuffer(
            input,
            0,
            values as Float32Array<ArrayBuffer>
          );
        }
        device.queue.writeBuffer(first, 0, new Uint32Array([bin]));
        const encoder = device.createCommandEncoder();
        pool.dispatch(encoder, rows, a, c, count * dwells);
        pool.dispatch(encoder, cols, b, r, count * dwells);
        return pool.read(encoder, result, 2 * count * dwells * keep, 1000);
      }
    };
  } catch (e) {
    pool.dispose();
    throw e;
  }
};
