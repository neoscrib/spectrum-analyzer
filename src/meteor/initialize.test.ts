import {expect, it, vi} from "vitest";
import createMeteor from "../wasm-meteor/meteor";
import {meteorEngine} from "./engine";
import {wasmBinary, settings} from "./engine.fixture";

it("rejects unsupported rates, out-of-band recordings and invalid float input", async () => {
  const native = await createMeteor({wasmBinary});
  expect(() =>
    meteorEngine(settings, native, {format: "cu8", sampleRate: 100000})
  ).toThrow(/Sample rate/);
  expect(() =>
    meteorEngine({...settings, center: 137750000}, native, {
      format: "cu8",
      sampleRate: 187500
    })
  ).toThrow(/full LRPT/);
  const plugin = meteorEngine(settings, native, {
    format: "cf32",
    sampleRate: 240000
  });
  expect(() =>
    plugin.process(new Uint8Array(new Float32Array([NaN, 0]).buffer), 0)
  ).toThrow(/non-finite/);
  plugin.dispose();
});

it("releases the native instance when allocation fails", async () => {
  const native = await createMeteor({wasmBinary});
  const close = vi.spyOn(native, "_browser_close");
  vi.spyOn(native, "_malloc").mockReturnValueOnce(0);
  expect(() =>
    meteorEngine(settings, native, {format: "cu8", sampleRate: 240000})
  ).toThrow("allocate");
  expect(close).toHaveBeenCalledOnce();
});
