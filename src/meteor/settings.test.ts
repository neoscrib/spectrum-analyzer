import {expect, it} from "vitest";
import {DEFAULT_SETTINGS, validateSettings} from "./settings";

it("rejects a pass whose LRPT bandwidth would exceed the capture", () => {
  expect(validateSettings(DEFAULT_SETTINGS)).toBeUndefined();
  expect(
    validateSettings({
      ...DEFAULT_SETTINGS,
      center: DEFAULT_SETTINGS.frequency + DEFAULT_SETTINGS.sampleRate / 2
    })
  ).toMatch(/full LRPT/);
  expect(
    validateSettings({...DEFAULT_SETTINGS, frequencyBiasHz: -100001})
  ).toMatch(/bias/);
});
