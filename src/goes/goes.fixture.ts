import {readFile} from "node:fs/promises";
import {beforeAll} from "vitest";
import * as native from "../wasm/goes";
import {defaults} from "../model";
import {GOES_BAND, GOES_HZ} from "./model";

beforeAll(async () => {
  await native.default({
    module_or_path: await readFile(
      new URL("../wasm/goes_bg.wasm", import.meta.url)
    )
  });
});

export const settings = {
  ...defaults,
  decoder: "goes" as const,
  center: GOES_HZ - 180000,
  channel: GOES_HZ,
  bandwidth: GOES_BAND
};
