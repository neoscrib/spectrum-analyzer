import {finite, isList, isRecord} from "../json";
import type {Settings} from "../model";
import type {DmrOptions} from "./model";

const validHz = (hz: unknown): hz is number =>
  finite(hz) && Number.isInteger(hz) && hz >= 100000 && hz <= 7250000000;

export const validChannels = (value: unknown): value is number[] =>
  isList(value) &&
  value.length <= 7 &&
  value.every(validHz) &&
  new Set(value).size === value.length;

// Discovery and fixed monitoring accept the same pasted downlinks.
export const parseDownlinks = (text: string): number[] => {
  const values = new Set<number>();
  const tokens = text.replace(/(\d)\s*MHz\b/gi, "$1").split(/[\s,;]+/);
  for (const token of tokens.filter(Boolean)) {
    const hz = Math.round(Number(token) * 1e6);
    if (!/^\d+(?:|\.\d{1,6})$/.test(token) || !validHz(hz)) {
      throw Error(
        "Enter downlinks in MHz, separated by spaces, commas or new lines."
      );
    }
    values.add(hz);
  }
  return [...values];
};

export const parseAdditional = (text: string, primary: number): number[] => {
  const channels = parseDownlinks(text).filter(
    (hz) => hz !== Math.round(primary)
  );
  if (!validChannels(channels)) {
    throw Error("Enter up to seven additional DMR frequencies.");
  }
  return channels;
};

export const additionalChannels = (options: DmrOptions): number[] =>
  options.capacity?.enabled ? [] : (options.channels ?? []);

export const monitorFrequencies = (
  settings: Pick<Settings, "channel" | "center" | "dmr">,
  width: number
): number[] => {
  const hz = new Set([
    Math.round(settings.channel),
    ...additionalChannels(settings.dmr)
  ]);
  return [...hz].filter(
    (f) => Math.abs(f - settings.center) + 6250 <= width / 2
  );
};

export const dmrMetadata = (
  settings: Settings
): {channelHz: number; channels?: number[]} => {
  const channels = additionalChannels(settings.dmr);
  return {
    channelHz: Math.round(settings.channel),
    ...(channels.length ? {channels} : {})
  };
};

export const dmrReplay = (
  settings: Settings,
  center: number,
  metadata: unknown
): Pick<Settings, "channel" | "dmr"> => {
  const inBand = (hz: number) => Math.abs(hz - center) + 6250 <= 1200000;
  const {dmr} = settings;
  if (!isRecord(metadata) || !("channelHz" in metadata)) {
    return {channel: inBand(settings.channel) ? settings.channel : center, dmr};
  }
  const channel = metadata.channelHz;
  if (!finite(channel) || !Number.isSafeInteger(channel) || !inBand(channel)) {
    throw Error("Invalid DMR channel frequency.");
  }
  // Older recordings only specify the primary channel. Keep their existing
  // behavior, including replay with a locally configured Capacity Plus map.
  if (!("channels" in metadata)) {
    return {channel, dmr};
  }
  if (!validChannels(metadata.channels)) {
    throw Error("Invalid DMR additional frequencies.");
  }
  const options = {...dmr, channels: metadata.channels};
  delete options.capacity;
  return {channel, dmr: options};
};
