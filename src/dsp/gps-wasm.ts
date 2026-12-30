import type * as gpsModule from "../wasm/gps";

export type LoadGpsWasmResult = {
  module: GpsModule;
  compiled: WebAssembly.Module;
  memory: WebAssembly.Memory;
  engine: "simd" | "scalar";
};

type GpsModule = typeof gpsModule;
// A tiny fixed-width SIMD module: () -> v128, i8x16.splat(i32.const 0).
// validate() safely returns false on older engines, before accelerated loading.
export const gpsSimdSupported = (): boolean => {
  return WebAssembly.validate(
    new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 8, 1,
      6, 0, 65, 0, 253, 15, 11
    ])
  );
};
let loaded:
  | Promise<{
      module: GpsModule;
      compiled: WebAssembly.Module;
      memory: WebAssembly.Memory;
      engine: "simd" | "scalar";
    }>
  | undefined;
export const loadGpsWasm = (): Promise<LoadGpsWasmResult> => {
  return (loaded ??= (async () => {
    if (gpsSimdSupported()) {
      try {
        const module = await import("../wasm/gps_simd");
        const compiled = await compile(
          new URL("../wasm/gps_simd_bg.wasm", import.meta.url)
        );
        const {memory} = module.initSync({module: compiled});
        return {module, compiled, memory, engine: "simd" as const};
      } catch {
        // A failed/unsupported accelerated download must still allow the
        // portable receiver, including an older offline app cache.
      }
    }
    const module = await import("../wasm/gps");
    const compiled = await compile(
      new URL("../wasm/gps_bg.wasm", import.meta.url)
    );
    const {memory} = module.initSync({module: compiled});
    return {module, compiled, memory, engine: "scalar" as const};
  })().catch((error) => {
    loaded = undefined;
    throw error;
  }));
};

// Structured-clone the compiled code to the acquisition worker. Instances
// and linear memories remain independent and the binary is fetched once.
async function compile(url: URL) {
  const response = await fetch(url);
  if (!response.ok) {
    throw Error(`GPS WASM download failed (${response.status})`);
  }
  return response.headers.get("Content-Type") === "application/wasm" &&
    WebAssembly.compileStreaming
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}
