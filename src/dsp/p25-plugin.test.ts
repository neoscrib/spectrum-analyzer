import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("recovers a control message from the P25 test transmitter", async () => {
  const events = await decodeExample("p25", 40);
  expect(events).toContainEqual(
    expect.objectContaining({type: "message", protocol: "p25"})
  );
});
