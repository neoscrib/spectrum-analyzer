import {required} from "../required.ts";
import {beforeAll} from "vitest";
import {readFile} from "node:fs/promises";
import createAdsb, {type AdsbModule} from "../wasm-adsb/adsb";
import type {ModeSFrame} from "./model";
import type {CprResolver} from "./tracker";

let native: AdsbModule;

let p: number;

export let resolve: CprResolver;

export const parse = (hex: string, at = 1): ModeSFrame =>
  required(tryParse(hex, at), "Mode S frame");

export function tryParse(hex: string, at = 1): ModeSFrame | undefined {
  native.HEAPU8.set(Buffer.from(hex, "hex"), p);
  native._adsb_frame(p, hex.length / 2, at);
  return (
    JSON.parse(native.UTF8ToString(native._adsb_take())) as ModeSFrame[]
  )[0];
}

beforeAll(async () => {
  native = await createAdsb({
    wasmBinary: await readFile(
      new URL("../wasm-adsb/adsb.wasm", import.meta.url)
    )
  });
  native._adsb_init(1);
  p = native._malloc(131072);
  resolve = (type, ref, even, odd, useOdd) =>
    JSON.parse(
      native.UTF8ToString(
        native._adsb_cpr(
          type,
          ref.lat,
          ref.lon,
          even.lat,
          even.lon,
          odd.lat,
          odd.lon,
          useOdd ? 1 : 0,
          even.surface ? 1 : 0
        )
      )
    );
});
