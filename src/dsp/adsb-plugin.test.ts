import {vi, it, expect} from "vitest";
vi.mock("../wasm-adsb/adsb.wasm?url", () => ({
  default: process.cwd() + "/src/wasm-adsb/adsb.wasm"
}));

import {decodeExample} from "../test/decoder";

it("turns generated Mode S bursts into a tracking update", async () => {
  const events = await decodeExample("adsb", 8);
  expect(
    events.some(
      (e) =>
        e.type === "telemetry" &&
        e.protocol === "adsb" &&
        e.batch.aircraft.length > 0
    )
  ).toBe(true);
});
