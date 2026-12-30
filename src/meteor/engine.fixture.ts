import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {defaults} from "../model";
import {MeteorImageStore} from "./image-store";
import type {MeteorStatus} from "./model";
import type {DecoderEvent} from "../types";

export const wasmBinary = readFileSync(
  new URL("../wasm-meteor/meteor.wasm", import.meta.url)
);

export const settings = {
  ...defaults,
  decoder: "meteor" as const,
  center: 137900000,
  channel: 137900000,
  bandwidth: 180000
};

export const fixture = new URL(
  "../../fixtures/meteor_m2_72k.wav",
  import.meta.url
);

export const hash = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

export const collector = (): {
  images: MeteorImageStore;
  status: () => MeteorStatus | undefined;
  take(events: DecoderEvent[]): void;
} => {
  let status: MeteorStatus | undefined;
  const images = new MeteorImageStore();
  return {
    images,
    status: () => status,
    take(events: DecoderEvent[]) {
      for (const e of events) {
        if (e.type === "telemetry" && e.protocol === "meteor") {
          status = e.status;
        }
        if (e.type === "image") {
          images.merge(e.image);
        }
      }
    }
  };
};
