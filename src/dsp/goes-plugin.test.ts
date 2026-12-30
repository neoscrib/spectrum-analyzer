import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("runs generated HRIT samples through the satellite receiver", async () => {
  const events = await decodeExample("goes", 14);
  expect(
    events.some(
      (e) =>
        e.type === "telemetry" && e.protocol === "goes" && e.batch.valid > 0
    )
  ).toBe(true);
});
