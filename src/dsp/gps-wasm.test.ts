import {expect, it} from "vitest";
import {loadGpsWasm, gpsSimdSupported} from "./gps-wasm";
import "../test/decoder";

it("shares compiled GPS code across repeated acquisition requests", async () => {
  const [a, b] = await Promise.all([loadGpsWasm(), loadGpsWasm()]);
  expect(a.engine).toBe(gpsSimdSupported() ? "simd" : "scalar");
  expect(a.compiled).toBe(b.compiled);
  expect(a.memory).toBe(b.memory);
});
