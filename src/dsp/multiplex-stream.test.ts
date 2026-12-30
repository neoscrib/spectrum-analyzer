import { afterEach, expect, it, vi } from "vitest";
import { drainReports, hardware } from "../gpu/runtime";
import { multiplexKernel } from "../gpu/fft";
import { MultiplexAnalyzer } from "./multiplex-spectrum";
import { MultiplexStream } from "./multiplex-stream";

vi.mock("../gpu/runtime", async (original) => ({
  ...(await original<typeof import("../gpu/runtime")>()),
  hardware: vi.fn(async () => ({})),
}));
vi.mock("../gpu/fft", () => ({ multiplexKernel: vi.fn() }));

afterEach(() => {
  drainReports();
  vi.clearAllMocks();
});

const rate = 240000;
function batch(hz: number) {
  return Float32Array.from(
    { length: 6 * 4096 },
    (_, i) => 0.15 + 0.08 * Math.sin((2 * Math.PI * i * hz) / rate),
  );
}

it("keeps split windows and the publication cadence in CPU-only mode", () => {
  const stream = new MultiplexStream(rate, "cpu");
  const cpu = new MultiplexAnalyzer(rate);
  const samples = batch(19000);
  for (let n = 0; n < 3; n++) {
    cpu.push(samples);
    expect(stream.process(samples.subarray(0, 12437))).toBeUndefined();
    expect(stream.process(samples.subarray(12437))).toEqual(cpu.snapshot());
  }
  expect(hardware).not.toHaveBeenCalled();
  stream.dispose();
});

it.each(["error", "late", "closed"])(
  "keeps processing while a GPU readback is pending (%s)",
  async (scenario) => {
    let finish!: (result: Float32Array<ArrayBuffer>) => void;
    let fail!: (error: Error) => void;
    const read = new Promise<Float32Array<ArrayBuffer>>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
    const kernel = { run: vi.fn(() => read), dispose: vi.fn() };
    vi.mocked(multiplexKernel).mockResolvedValue(kernel);
    const stream = new MultiplexStream(rate, "gpu");
    const cpu = new MultiplexAnalyzer(rate);
    const pilot = batch(19000),
      rds = batch(57000);
    await vi.waitFor(() => expect(multiplexKernel).toHaveBeenCalledOnce());
    for (let n = 0; n < 6; n++) {
      cpu.push(pilot);
      stream.process(pilot);
    }
    expect(stream.process(rds)).toBeUndefined();
    expect(kernel.run).toHaveBeenCalledOnce();
    if (scenario === "closed") {
      stream.dispose();
      finish(new Float32Array(1111));
      await read;
      expect(stream.snapshot()).toEqual(cpu.snapshot());
      expect(drainReports()).toBeUndefined();
    } else {
      cpu.push(rds);
      if (scenario === "error") {
        fail(Error("Lost GPU"));
        await read.catch(() => {});
      }
      cpu.push(pilot);
      expect(stream.process(pilot)).toEqual(cpu.snapshot());
      finish(new Float32Array(1111));
      await Promise.resolve();
      expect(stream.snapshot()).toEqual(cpu.snapshot());
      expect(drainReports()?.[0]).toMatchObject({
        workload: "WFM multiplex FFT",
        backend: "CPU",
      });
      stream.dispose();
    }
    expect(kernel.dispose).toHaveBeenCalledOnce();
  },
);
