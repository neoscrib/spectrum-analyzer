import {expect, it} from "vitest";
import {receiverStatus} from "./metrics";

it("distinguishes simulated and replayed samples from live reception", () => {
  expect(receiverStatus("test")).toBe("TEST SOURCE");
  expect(receiverStatus("replay")).toBe("REPLAY");
  expect(receiverStatus("live")).toBe("RECEIVING");
});
