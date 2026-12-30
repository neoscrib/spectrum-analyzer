/** One device per JS realm. No IQ or speech data leaves the browser. */
export type Acceleration = "auto" | "cpu" | "gpu";
export const isAcceleration = (value: unknown): value is Acceleration => {
  return value === "auto" || value === "cpu" || value === "gpu";
};

export interface Decision {
  workload: string;
  backend: "CPU" | "WebGPU";
  reason: string;
  cpuMs?: number;
  gpuMs?: number;
}

// Workers send changes with their next normal reply. The window keeps the
// last decision for each workload so reopening the receiver panel is cheap.
const pending = new Map<string, Decision>();
let listener: ((d: Decision) => void) | undefined;
export const report = (d: Decision): void => {
  pending.set(d.workload, d);
  listener?.(d);
};
export const drainReports = (): Decision[] | undefined => {
  if (!pending.size) {
    return;
  }
  const changed = Array.from(pending.values());
  pending.clear();
  return changed;
};
export const observe = (listenerFn: (d: Decision) => void): (() => void) => {
  listener = listenerFn;
  pending.forEach(listenerFn);
  return () => {
    if (listener === listenerFn) {
      listener = undefined;
    }
  };
};
export const fallback = (workload: string, error: unknown): void => {
  const reason = error instanceof Error ? error.message : String(error);
  report({workload, backend: "CPU", reason: reason.slice(0, 140)});
};
export const bounded = async <T>(
  job: Promise<T>,
  ms: number,
  message = "GPU timed out"
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      job,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error(message)), ms);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const adapter = async () => {
  if (!globalThis.navigator?.gpu) {
    throw Error("WebGPU unavailable");
  }
  const a = await bounded(navigator.gpu.requestAdapter(), 3000);
  if (!a) {
    throw Error("No WebGPU adapter available");
  }
  if (
    a.info?.isFallbackAdapter ||
    /swiftshader|llvmpipe/i.test(a.info?.description ?? "")
  ) {
    throw Error("Only a software GPU is available");
  }
  return a;
};
export const probe = async (): Promise<string> => {
  const a = await adapter();
  return ["WebGPU available", a.info?.vendor, a.info?.architecture]
    .filter(Boolean)
    .join(" · ");
};

export class Hardware {
  failed?: Error;
  private callbacks = new Set<(e: Error) => void>();
  constructor(readonly device: GPUDevice) {
    void device.lost.then(() => this.fail("WebGPU device lost"));
    device.addEventListener("uncapturederror", () =>
      this.fail("WebGPU operation failed")
    );
  }
  check(): void {
    if (this.failed) {
      throw this.failed;
    }
  }
  onFailure(fn: (e: Error) => void): () => boolean {
    this.check();
    this.callbacks.add(fn);
    return () => this.callbacks.delete(fn);
  }
  private fail(message: string) {
    if (this.failed) {
      return;
    }
    this.failed = Error(message);
    for (const fn of this.callbacks) {
      fn(this.failed);
    }
    this.callbacks.clear();
  }
}

let opening: Promise<Hardware> | undefined;
export const hardware = async (
  mode: Acceleration,
  workload: string
): Promise<Hardware | undefined> => {
  if (mode === "cpu") {
    return;
  }
  try {
    opening ??= adapter().then(
      async (a) => new Hardware(await bounded(a.requestDevice(), 3000))
    );
    const hw = await opening;
    hw.check();
    return hw;
  } catch (error) {
    fallback(workload, error);
    return;
  }
};

// Compare steady-state latency, including transfer costs. Ignore the initial
// compilation/warmup and require headroom to switch an automatic workload.
export const medianMs = async (
  run: () => unknown,
  rounds = 5
): Promise<number | undefined> => {
  await run();
  const samples = [];
  for (let i = 0; i < rounds; i++) {
    const start = performance.now();
    await run();
    samples.push(performance.now() - start);
  }
  return samples.sort((a, b) => a - b)[Math.floor(rounds / 2)];
};
export const choose = (
  mode: Acceleration,
  workload: string,
  cpuMs: number,
  gpuMs: number
): boolean => {
  const valid =
    Number.isFinite(cpuMs) &&
    Number.isFinite(gpuMs) &&
    cpuMs >= 0 &&
    gpuMs >= 0;
  const gpu =
    valid && (mode === "gpu" || (mode === "auto" && gpuMs < cpuMs * 0.9));
  const decisionReason = () => {
    if (!valid) {
      return "Benchmark failed";
    }
    if (mode === "auto") {
      if (gpu) {
        return "Faster in benchmark";
      }
      return "Kept CPU after benchmark";
    }
    return "Selected by preference";
  };
  report({
    workload,
    backend: gpu ? "WebGPU" : "CPU",
    cpuMs,
    gpuMs,
    reason: decisionReason()
  });
  return gpu;
};
