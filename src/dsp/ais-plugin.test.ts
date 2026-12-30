import {vi, it, expect} from "vitest";
vi.mock("../wasm-ais/ais.wasm?url", () => ({
  default: process.cwd() + "/src/wasm-ais/ais.wasm"
}));

import {decodeExample} from "../test/decoder";

it("receives AIS reports through the native dual-channel decoder", async () => {
  const events = await decodeExample("ais", 25);
  expect(
    events.some(
      (e) =>
        e.type === "telemetry" &&
        e.protocol === "ais" &&
        e.batch.vessels.length > 0
    )
  ).toBe(true);
});
