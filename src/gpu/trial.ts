import type {Transform} from "./fft";
import {
  choose,
  fallback,
  hardware,
  type Acceleration,
  type Hardware
} from "./runtime";

interface Kernel {
  dispose(): void;
}

/** Compile outside the capture loop. Collect steady-state timings on real
 * blocks, so the benchmark doesn't double the work while streaming. */
export class Trial<T extends Kernel> {
  private kernel: T | undefined;
  private cpu: number[] = [];
  private gpu: number[] = [];
  private closed = false;
  constructor(
    private mode: Acceleration,
    private label: string,
    create: (hw: Hardware) => Promise<T>
  ) {
    if (mode === "cpu") {
      this.closed = true;
      return;
    }
    void hardware(mode, label)
      .then(async (hw) => {
        if (!hw || this.closed) {
          this.closed = true;
          return;
        }
        const kernel = await create(hw);
        if (this.closed) {
          kernel.dispose();
        } else {
          this.kernel = kernel;
        }
      })
      .catch((e) => this.fail(e));
  }
  get available(): boolean {
    return !this.closed;
  }
  get ready(): T | undefined {
    return this.cpu.length >= 6 ? this.kernel : undefined;
  }
  record(
    backend: "cpu" | "gpu",
    start: number,
    elapsed = performance.now() - start
  ): void {
    const measurements = backend === "cpu" ? this.cpu : this.gpu;
    if (this.closed || measurements.length >= 6) {
      return;
    }
    // A single long readback can consume several live IQ blocks. Do not
    // repeat a costly experiment on an already overloaded worker.
    if (
      backend === "gpu" &&
      this.mode === "auto" &&
      elapsed > 40 &&
      elapsed > Math.max(...this.cpu) * 2
    ) {
      this.fail(Error("GPU exceeded the live processing budget"));
      return;
    }
    measurements.push(elapsed);
    if (backend === "gpu" && measurements.length === 6) {
      const mid = (a: number[]) => a.slice(1).sort((x, y) => x - y)[2]!;
      if (!choose(this.mode, this.label, mid(this.cpu), mid(this.gpu))) {
        this.dispose();
      }
    }
  }
  fail(error: unknown): void {
    if (!this.closed) {
      fallback(this.label, error);
    }
    this.dispose();
  }
  dispose(): void {
    this.closed = true;
    this.kernel?.dispose();
    this.kernel = undefined;
  }
}

export const transformTrial = (
  mode: Acceleration,
  kind: Transform
): Trial<{
  dispose: () => void;
  run(data: Uint8Array | Float32Array): Promise<Float32Array<ArrayBuffer>>;
}> => {
  const {[kind]: label} = {
    display: "Spectrum FFT",
    search: "Find Frequency FFTs",
    meteor: "METEOR bias FFTs"
  };
  return new Trial(mode, label, async (hw) =>
    (await import("./fft")).fftKernel(hw, kind)
  );
};
export type TransformTrial = ReturnType<typeof transformTrial>;
