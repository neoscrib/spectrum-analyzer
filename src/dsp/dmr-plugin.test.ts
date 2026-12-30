import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("passes the generated signal through the DMR channel filter and event decoder", async () => {
  const events = await decodeExample("dmr", 16);
  expect(
    events.some(
      (e) =>
        e.type === "telemetry" &&
        e.protocol === "dmr" &&
        e.batch.events.length > 0
    )
  ).toBe(true);
});
