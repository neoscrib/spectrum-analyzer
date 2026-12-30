import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("emits receiver telemetry from generated L1 IQ without a separate search worker", async () => {
  const events = await decodeExample("gps", 6);
  expect(
    events.some(
      (e) =>
        e.type === "telemetry" &&
        e.protocol === "gps" &&
        e.batch.sampleRate === 2400000
    )
  ).toBe(true);
});
