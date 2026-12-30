import {expect, it} from "vitest";
import {tuning} from "./schedule-display";
import {defaults} from "../model";

it("labels test tuning and includes the hardware sample rate in the summary", () => {
  const a = tuning({settings: defaults, monitor: null, generated: true});
  expect(a).toContain("Test");
  expect(a).toContain("2.4 MSPS");
  expect(a).toContain(String(defaults.center / 1e6));
});
