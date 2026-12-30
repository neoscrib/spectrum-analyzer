import {expect, it} from "vitest";
import {defaults, validateSettings} from "../model";
import {captureMetadata} from "../recording/model";
import {channelsInBand, nxdnReplay, parseChannels} from "./model";

const center = 438400000;
const channel = 438506250;
const settings = {
  ...defaults,
  decoder: "nxdn" as const,
  bandwidth: 6250,
  center,
  channel,
  nxdn: parseChannels("438.51875 438.53125", "0")
};

it("keeps exact channel steps, removes an overlapping primary and checks usable RF width", () => {
  expect(channelsInBand(settings)).toEqual([channel, 438518750, 438531250]);
  expect(channelsInBand({...settings, channel: 438518750})).toEqual([
    438518750, 438531250
  ]);
  expect(channelsInBand(settings, 240000)).toEqual([channel]);
  expect(() => validateSettings(settings)).not.toThrow();
  expect(() => parseChannels("0x10", "")).toThrow("MHz");
  expect(() => parseChannels("438.5,438.5000", "")).toThrow("distinct");
  expect(() => parseChannels("", "64")).toThrow("RAN");
  expect(() =>
    validateSettings({...settings, nxdn: {channels: [], ran: -1}})
  ).toThrow("NXDN");
});

it("round trips Spectrum recordings and restricts external NXDN hints to the capture", () => {
  const meta: unknown = JSON.parse(
    captureMetadata(
      {
        source: "live",
        filename: "test.cu8",
        settings,
        startedAt: "2026-01-01T00:00:00Z"
      },
      4800000,
      "stopped"
    )
  );
  expect(nxdnReplay(defaults, center, meta)).toEqual({
    channel,
    nxdn: settings.nxdn
  });
  expect(() => nxdnReplay(defaults, 100e6, meta)).toThrow(/Invalid NXDN/);
  const hint = (hz: number) => ({
    "core:label": "NXDN48 traffic",
    "core:freq_lower_edge": hz - 3125,
    "core:freq_upper_edge": hz + 3125
  });
  expect(
    nxdnReplay(defaults, center, {
      annotations: [
        null,
        hint(100e6),
        hint(channel),
        hint(channel),
        hint(438518750)
      ]
    })
  ).toEqual({channel, nxdn: {channels: [438518750], ran: null}});
  expect(nxdnReplay(defaults, center, null)).toEqual({channel: center});
});
