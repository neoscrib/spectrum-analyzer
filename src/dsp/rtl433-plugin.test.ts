import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("publishes structured device messages from generated RF", async () => {
  const events = await decodeExample("rtl433", 120);
  expect(events).toContainEqual(
    expect.objectContaining({type: "message", protocol: "rtl433"})
  );
});
