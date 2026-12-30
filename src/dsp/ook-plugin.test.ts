import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("recovers a burst from the generated OOK carrier", async () => {
  const events = await decodeExample("ook", 24);
  expect(events).toContainEqual(
    expect.objectContaining({type: "message", protocol: "ook"})
  );
});
