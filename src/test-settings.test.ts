import {expect, it} from "vitest";
import {testSettings} from "./test-settings";
import {defaults} from "./model";

it("chooses the test station and keeps a compatible filter and gain", () => {
  const settings = testSettings({
    ...defaults,
    decoder: "nfm",
    gain: 29.9,
    bandwidth: 12500
  });
  expect(settings).toMatchObject({
    decoder: "nfm",
    channel: 462562500,
    center: 462400000,
    gain: 29.9,
    bandwidth: 12500
  });
  expect(testSettings({...defaults, decoder: "none"}).decoder).toBe("wfm");
});
