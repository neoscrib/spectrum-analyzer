import {expect, it} from "vitest";
import {defaults, validateSettings} from "../model";
import {captureMetadata} from "../recording/model";
import {inspectIqReplay} from "../recording/replay";
import {
  additionalChannels,
  dmrReplay,
  monitorFrequencies,
  parseAdditional
} from "./monitor";

const channel = 438500000;
const center = 438400000;
const settings = {
  ...defaults,
  decoder: "dmr" as const,
  bandwidth: 12500,
  center,
  channel,
  dmr: {...defaults.dmr, channels: [438293750, 438800000, 445500000]}
};
const capacity = {
  enabled: true,
  color: 3,
  repeaters: [{number: 7, hz: channel}]
};

it("keeps input order and exact Hz, skipping duplicates, the primary and unsafe edges", () => {
  expect(
    parseAdditional("438.293750 MHz, 438.5; 438.8\n438.8000 445.5", channel)
  ).toEqual(settings.dmr.channels);
  expect(parseAdditional("438.123456", channel)).toEqual([438123456]);
  expect(parseAdditional("", channel)).toEqual([]);
  expect(monitorFrequencies(settings, 225000)).toEqual([channel, 438293750]);
  expect(monitorFrequencies(settings, 224999)).toEqual([channel]);
  expect(
    monitorFrequencies({...settings, channel: 438800000}, 2400000)
  ).toEqual([438800000, 438293750]);
  expect(additionalChannels({...settings.dmr, capacity})).toEqual([]);
  expect(() => validateSettings(settings)).not.toThrow();
  expect(parseAdditional("1 2 3 4 5 6 7", channel)).toHaveLength(7);
});

it("rejects invalid or unbounded lists in the form, settings and file metadata", () => {
  for (const text of [
    "1 2 3 4 5 6 7 8",
    "0x12",
    "4.1234567",
    "0",
    "7555",
    "-70",
    "Infinity"
  ]) {
    expect(() => parseAdditional(text, channel)).toThrow(/MHz|seven/);
  }
  for (const channels of [
    [channel, channel],
    [1.5],
    Array.from({length: 8}, (_, i) => channel + i * 12500),
    [Infinity]
  ]) {
    expect(() =>
      validateSettings({...settings, dmr: {...settings.dmr, channels}})
    ).toThrow(/DMR/);
    expect(() =>
      dmrReplay(settings, center, {channelHz: channel, channels})
    ).toThrow(/DMR/);
  }
  expect(() =>
    dmrReplay(settings, center, {channelHz: channel, channels: ["438.8"]})
  ).toThrow(/DMR/);
  expect(() => dmrReplay(settings, center, {channelHz: 445500000})).toThrow(
    /DMR/
  );
});

it("replays the recorded frequencies without overwriting a live site or inventing a map", async () => {
  const live = {...settings, dmr: {...defaults.dmr, capacity}};
  const file = new File([new Uint8Array(1024)], "recording.cu8");
  const text = captureMetadata(
    {
      settings,
      source: "test",
      filename: file.name,
      startedAt: "2026-01-01T00:00:00Z"
    },
    file.size,
    "stopped"
  );
  const replay = await inspectIqReplay(
    file,
    new File([text], "recording.sigmf-meta"),
    live
  );
  expect(replay.settings.dmr).toEqual(settings.dmr);
  expect(monitorFrequencies(replay.settings, replay.source.sampleRate)).toEqual(
    [channel, 438293750, 438800000]
  );
  expect(live.dmr.capacity).toBe(capacity);
  expect(dmrReplay(live, center, {channelHz: channel}).dmr).toBe(live.dmr);
  expect(dmrReplay(settings, center, undefined).dmr).toBe(settings.dmr);
});
