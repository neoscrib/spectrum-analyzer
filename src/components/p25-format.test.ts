import {expect, it} from "vitest";
import {channelName, frequency} from "./p25-format";

it("separates the band identifier from the channel before its frequency resolves", () => {
  expect(channelName(0x114b)).toBe("1-331");
  expect(frequency(null)).toBe("Unresolved");
  expect(frequency(853075000)).toBe("853.075000");
});
