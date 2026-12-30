import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("publishes narrowband receiver state and decoded audio", async () => {
  const events = await decodeExample("nfm", 24);
  expect(events).toContainEqual(
    expect.objectContaining({type: "telemetry", protocol: "nfm"})
  );
  expect(events.some((e) => e.type === "audio")).toBe(true);
});
