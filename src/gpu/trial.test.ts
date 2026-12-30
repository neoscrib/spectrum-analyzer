import type * as runtimeModule from "./runtime";
import {it, expect, vi, afterEach} from "vitest";
import {Trial, type TransformTrial} from "./trial";
import {drainReports, hardware} from "./runtime";
import {SearchSampler} from "../find-frequency/sampler";

import {dimensions} from "./gps";

vi.mock("./runtime", async (original) => ({
  ...(await original<typeof runtimeModule>()),
  hardware: vi.fn<() => Promise<object>>(async () => ({}))
}));
afterEach(() => {
  drainReports();
  vi.clearAllMocks();
});
it("does not load a kernel when CPU only is selected", () => {
  const create = vi.fn<() => Promise<{dispose(): void}>>();
  const trial = new Trial("cpu", "CPU", create);
  expect(trial.available).toBe(false);
  expect(hardware).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});
it.each([
  [2, true],
  [4, false],
  [45, false]
] as const)(
  "selects a measured workload and retires slow devices (%d ms)",
  async (cost, keep) => {
    const kernel = {dispose: vi.fn<() => void>()};
    const trial = new Trial("auto", "bank", async () => kernel);
    for (let i = 0; i < 6; i++) {
      trial.record("cpu", 0, 4);
    }
    await vi.waitFor(() => expect(trial.ready).toBe(kernel));
    trial.record("gpu", 0, cost);
    expect(trial.available).toBe(cost !== 45);
    for (let i = 0; i < 5; i++) {
      trial.record("gpu", 0, cost);
    }
    expect(!!trial.ready).toBe(keep);
    expect(drainReports()?.[0]?.backend).toBe(keep ? "WebGPU" : "CPU");
    trial.dispose();
    expect(kernel.dispose).toHaveBeenCalledOnce();
  }
);
it("checks FFT factors for both GPS signals and declines unsupported rate plans", () => {
  expect(dimensions(2400)).toEqual([48, 50]);
  expect(dimensions(96000)).toEqual([300, 320]);
  expect(() => dimensions(2046)).toThrow(/native GPS FFT/i);
});
it("recovers settled samples and partial frames exactly after a failed readback", async () => {
  const make = () =>
    new SearchSampler(
      {
        id: 1,
        revision: 1,
        seconds: 0.025,
        reactionSeconds: 0.002,
        usableRate: 2200000
      },
      433920000,
      2400000
    );
  const a = make();
  const b = make();
  const fail = vi.fn<(error: unknown) => void>();
  const trial = {
    available: true,
    ready: {
      run: async () => {
        throw Error("readback lost");
      }
    },
    fail
  } as unknown as TransformTrial;
  let update;
  for (let j = 0; j < 8 && !update?.result; j++) {
    const block = Uint8Array.from(
      {length: 129998},
      (_, i) => (i * 37 + j) % 256
    );
    update = await b.pushAsync(block, trial);
    expect(update).toEqual(a.push(block));
  }
  expect(fail).toHaveBeenCalled();
  expect(update?.result).toBeDefined();
});
