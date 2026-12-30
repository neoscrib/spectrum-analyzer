import {vi, it, expect} from "vitest";
vi.mock("../wasm-meteor/meteor.wasm?url", () => ({
  default: process.cwd() + "/src/wasm-meteor/meteor.wasm"
}));

import {decodeExample} from "../test/decoder";

it("reports signal status without fabricating LRPT imagery on noise", async () => {
  const events = await decodeExample("meteor", 16);
  expect(
    events.some(
      (e) =>
        e.type === "telemetry" &&
        e.protocol === "meteor" &&
        e.constellation instanceof Float32Array
    )
  ).toBe(true);
  expect(events.some((e) => e.type === "image")).toBe(false);
});
