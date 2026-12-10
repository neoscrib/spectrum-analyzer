import { expect, it } from "vitest";
import { defaults } from "../model";
import { sourceDefaults } from "../sources/model";
import { ArmerControlSearch, controlProposal } from "./control-search";
import type { SystemInformation } from "./model";

const primary = 853075000,
  secondary = 853875000;
const settings = {
  ...defaults,
  decoder: "armer" as const,
  center: 852400000,
  channel: primary,
  bandwidth: 12500,
};
const receiver = sourceDefaults("rtl");
const base = {
  now: 0,
  enabled: true,
  active: true,
  paused: false,
  fresh: true,
  locked: false,
  settings,
  receiver,
  saved: [primary, secondary, secondary, NaN],
};
it("waits for actual lock loss, preserves the current capture when possible, and waits again after each retune", () => {
  const search = new ArmerControlSearch();
  expect(search.observe(base)).toBeNull();
  expect(search.observe({ ...base, now: 4999 })).toBeNull();
  const proposed = search.observe({ ...base, now: 5000 })!;
  expect(proposed.channel).toBe(secondary);
  expect(Math.abs(proposed.center - secondary)).toBeLessThan(1168001);
  const retuned = { ...settings, ...proposed };
  expect(search.observe({ ...base, settings: retuned, now: 5100 })).toBeNull();
  expect(search.observe({ ...base, settings: retuned, now: 10099 })).toBeNull();
  expect(
    search.observe({ ...base, settings: retuned, now: 10100 })?.channel,
  ).toBe(primary);
});
it("does not abandon a locked channel or act on stale telemetry, paused recording, disabled search or disconnect", () => {
  for (const override of [
    { locked: true },
    { fresh: false },
    { paused: true },
    { enabled: false },
    { active: false },
  ]) {
    const search = new ArmerControlSearch();
    search.observe(base);
    expect(search.observe({ ...base, now: 10000, ...override })).toBeNull();
    expect(search.observe({ ...base, now: 11000 })).toBeNull();
    expect(search.observe({ ...base, now: 16000 })?.channel).toBe(secondary);
  }
});
it("prefers CRC-learned current-site controls and keeps them through an acquisition attempt", () => {
  const search = new ArmerControlSearch();
  const information = {
    network: { wacn: 781831 },
    site: { system: 1039, rfss: 5, site: 75 },
    primary: { downlink: primary },
    secondary: [{ downlink: 852462500 }],
  } as SystemInformation;
  search.observe({ ...base, information, locked: true });
  const proposal = search.observe({ ...base, now: 5000 })!;
  expect(proposal).toEqual({ channel: 852462500, center: settings.center });
  expect(
    search.observe({
      ...base,
      now: 5100,
      settings: { ...settings, ...proposal },
    }),
  ).toBeNull();
  expect(
    search.observe({
      ...base,
      now: 10100,
      settings: { ...settings, ...proposal },
    })?.channel,
  ).toBe(secondary);
});
it("does not retune when only the current or uncapturable controls remain", () => {
  const search = new ArmerControlSearch();
  const input = { ...base, saved: [primary, NaN, -1, 9000000000] };
  search.observe(input);
  expect(search.observe({ ...input, now: 5000 })).toBeNull();
});
it("respects disjoint tuning ranges and fixed-center remote receivers", () => {
  expect(
    controlProposal(settings, secondary, {
      ...receiver,
      frequencyRanges: [[900000000, 910000000]],
    }),
  ).toBeNull();
  expect(
    controlProposal(settings, secondary, { ...receiver, canControl: false }),
  ).toBeNull();
  expect(
    controlProposal(settings, 852462500, { ...receiver, canControl: false }),
  ).toEqual({ center: settings.center, channel: 852462500 });
});
