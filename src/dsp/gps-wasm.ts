type GpsModule = typeof import("../wasm/gps");
// A tiny fixed-width SIMD module: () -> v128, i8x16.splat(i32.const 0).
// validate() safely returns false on older engines, before accelerated loading.
export function gpsSimdSupported(): boolean {
  return WebAssembly.validate(
    new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 8, 1,
      6, 0, 65, 0, 253, 15, 11,
    ]),
  );
}
let loaded:
  Promise<{ module: GpsModule; engine: "simd" | "scalar" }> | undefined;
export function loadGpsWasm() {
  return (loaded ??= (async () => {
    if (gpsSimdSupported()) {
      try {
        const module = await import("../wasm/gps_simd");
        await module.default();
        return { module, engine: "simd" as const };
      } catch {
        // A failed/unsupported accelerated download must still allow the
        // portable receiver, including an older offline app cache.
      }
    }
    const module = await import("../wasm/gps");
    await module.default();
    return { module, engine: "scalar" as const };
  })().catch((error) => {
    loaded = undefined;
    throw error;
  }));
}
