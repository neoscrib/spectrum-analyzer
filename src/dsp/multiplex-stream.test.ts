import type * as runtimeModule from "../gpu/runtime";
import {afterEach, expect, it, vi} from "vitest";
import {drainReports, hardware} from "../gpu/runtime";
import {multiplexKernel} from "../gpu/fft";
import {MultiplexAnalyzer} from "./multiplex-spectrum";
import {MultiplexStream} from "./multiplex-stream";

vi.mock("../gpu/runtime", async (original) => ({
  ...(await original<typeof runtimeModule>()),
  hardware: vi.fn<() => Promise<object>>(async () => ({}))
}));
vi.mock("../gpu/fft", () => ({
  multiplexKernel: vi.fn<typeof multiplexKernel>()
}));

afterEach(() => {
  drainReports();
  vi.clearAllMocks();
});

const rate = 240000;
const batch = (hz: number) => {
  return Float32Array.from(
    {length: 6 * 4096},
    (_, i) => 0.15 + 0.08 * Math.sin((2 * Math.PI * i * hz) / rate)
  );
};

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

it.each([5, 10, 15, 20, 30])(
  "keeps the same source-time decay at %i fps",
  (fps) => {
    const stream = new MultiplexStream(rate, "cpu", {fps, decayMs: 200});
    const tone = batch(19000);
    const frames = [];
    for (let i = 0; i < 24; i++) {
      const frame = stream.process(
        i < 12 ? tone.subarray(0, 4096) : new Float32Array(4096)
      );
      if (frame) {
        frames.push(frame);
      }
    }
    expect(frames).toHaveLength(24 / Math.round(rate / (4096 * fps)));
    const before = frames.find((frame) => frame.averages === 12)!;
    const after = frames.at(-1)!;
    expect(after.bins[324]! - before.bins[324]!).toBeCloseTo(
      10 * Math.log10(Math.exp((-12 * 4096) / (rate * 0.2))),
      4
    );
    stream.dispose();
  }
);

it("carries partial samples and the running average across a live rate change", () => {
  const original = new MultiplexStream(rate, "cpu");
  const cpu = new MultiplexAnalyzer(rate);
  const samples = batch(19000);
  original.process(samples);
  original.process(samples.subarray(0, 9800));
  const next = original.reconfigure({fps: 30, decayMs: 600});
  cpu.push(samples);
  cpu.push(samples.subarray(0, 16384));
  expect(next.process(samples.subarray(9800, 16384))).toEqual(cpu.snapshot());
  next.dispose();
});

const pendingRead = async () => {
  let finish!: (result: Float32Array<ArrayBuffer>) => void;
  let fail!: (error: Error) => void;
  const read = new Promise<Float32Array<ArrayBuffer>>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const kernel = {
    run: vi.fn<() => typeof read>(() => read),
    dispose: vi.fn<() => void>()
  };
  vi.mocked(multiplexKernel).mockResolvedValue(kernel);
  const stream = new MultiplexStream(rate, "gpu");
  const cpu = new MultiplexAnalyzer(rate);
  const pilot = batch(19000);
  const rds = batch(57000);
  await vi.waitFor(() => expect(multiplexKernel).toHaveBeenCalledOnce());
  for (let n = 0; n < 6; n++) {
    cpu.push(pilot);
    stream.process(pilot);
  }
  expect(stream.process(rds)).toBeUndefined();
  expect(kernel.run).toHaveBeenCalledOnce();
  return {cpu, stream, pilot, rds, finish, fail, read, kernel};
};

it("preserves pending samples across reconfiguration", async () => {
  const {cpu, stream, rds, finish, read, kernel} = await pendingRead();
  cpu.push(rds);
  expect(stream.process(rds)).toBeUndefined();
  cpu.push(rds);
  const next = stream.reconfigure({fps: 30, decayMs: 100});
  finish(new Float32Array(1111));
  await read;
  expect(next.snapshot()).toEqual(cpu.snapshot());
  const frame = next.process(new Float32Array(8192))!;
  expect(frame.averages).toBe(cpu.averages + 2);
  expect(frame.bins[324]! - cpu.snapshot().bins[324]!).toBeCloseTo(
    10 * Math.log10(Math.exp(-8192 / (rate * 0.1))),
    4
  );
  next.dispose();
  expect(kernel.dispose).toHaveBeenCalledOnce();
});

it("discards a late GPU result after disposal", async () => {
  const {cpu, stream, finish, read, kernel} = await pendingRead();
  stream.dispose();
  finish(new Float32Array(1111));
  await read;
  expect(stream.snapshot()).toEqual(cpu.snapshot());
  expect(drainReports()).toBeUndefined();
  expect(kernel.dispose).toHaveBeenCalledOnce();
});

it("recovers on CPU after GPU failure", async () => {
  const {cpu, stream, pilot, rds, fail, read, kernel} = await pendingRead();
  cpu.push(rds);
  fail(Error("Lost GPU"));
  await read.catch(() => {});
  cpu.push(pilot);
  expect(stream.process(pilot)).toEqual(cpu.snapshot());

  await Promise.resolve();
  expect(stream.snapshot()).toEqual(cpu.snapshot());
  expect(drainReports()?.[0]).toMatchObject({
    workload: "WFM multiplex FFT",
    backend: "CPU"
  });
  stream.dispose();
  expect(kernel.dispose).toHaveBeenCalledOnce();
});

it("recovers on CPU if GPU readback falls behind", async () => {
  const {cpu, stream, pilot, rds, finish, kernel} = await pendingRead();
  cpu.push(rds);
  // One back-to-back batch can wait. A second forces recovery.
  expect(stream.process(rds)).toBeUndefined();
  cpu.push(rds);
  cpu.push(pilot);
  expect(stream.process(pilot)).toEqual(cpu.snapshot());
  finish(new Float32Array(1111));
  await Promise.resolve();
  expect(stream.snapshot()).toEqual(cpu.snapshot());
  expect(drainReports()?.[0]).toMatchObject({
    workload: "WFM multiplex FFT",
    backend: "CPU"
  });
  stream.dispose();
  expect(kernel.dispose).toHaveBeenCalledOnce();
});
