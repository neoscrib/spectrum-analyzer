import {expect, it} from "vitest";
import {selectDecoder} from "./decoder-settings";
import {defaults} from "./model";

it("restores a chosen P25 control frequency and leaves the prior settings unchanged", () => {
  const next = selectDecoder(defaults, "p25", 853075000);
  expect(next.channel).toBe(853075000);
  expect(next.decoder).toBe("p25");
  expect(defaults.decoder).toBe("wfm");
});
