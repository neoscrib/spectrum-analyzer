import {afterEach, it, expect, vi} from "vitest";
import {
  choose,
  drainReports,
  hardware,
  probe,
  Hardware,
  bounded
} from "./runtime";
import {readSettings} from "../model";

afterEach(() => {
  drainReports();
  vi.unstubAllGlobals();
});
it("upgrades saved tuning independently of GPU preferences", () => {
  for (const [value, mode] of [
    [null, "auto"],
    ["gpu", "gpu"],
    ["cpu", "cpu"],
    ["invalid", "auto"]
  ]) {
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify({center: 100200000, acceleration: value})
    });
    expect(readSettings()).toMatchObject({
      center: 100200000,
      acceleration: mode
    });
  }
});
it("requires headroom for automatic offload", () => {
  expect(choose("auto", "test", 10, 9.5)).toBe(false);
  expect(choose("auto", "test", 10, 7)).toBe(true);
  expect(choose("gpu", "test", 10, 30)).toBe(true);
  expect(choose("gpu", "test", 10, NaN)).toBe(false);
  expect(drainReports()).toHaveLength(1);
  expect(drainReports()).toBeUndefined();
});
it("does not request any device in CPU mode and avoids software adapters", async () => {
  const requestAdapter = vi.fn<
    () => Promise<{info: {isFallbackAdapter: boolean}}>
  >(async () => ({
    info: {isFallbackAdapter: true}
  }));
  vi.stubGlobal("navigator", {gpu: {requestAdapter}});
  expect(await hardware("cpu", "test")).toBeUndefined();
  expect(requestAdapter).not.toHaveBeenCalled();
  await expect(probe()).rejects.toThrow(/software/);
  vi.stubGlobal("navigator", {gpu: {requestAdapter: async () => null}});
  expect(await hardware("gpu", "test")).toBeUndefined();
  expect(drainReports()?.[0]?.backend).toBe("CPU");
});
it("invalidates all affected kernels on device loss", async () => {
  const d = new Hardware(
    Object.assign(new EventTarget(), {
      lost: Promise.resolve({reason: "unknown"})
    }) as unknown as GPUDevice
  );
  const fn = vi.fn<(error: Error) => void>();
  d.onFailure(fn);
  await Promise.resolve();
  expect(fn).toHaveBeenCalledOnce();
  expect(() => d.check()).toThrow(/lost/);
  await expect(bounded(new Promise(() => {}), 5)).rejects.toThrow(/timed out/);
});
