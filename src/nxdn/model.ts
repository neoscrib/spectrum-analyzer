import {finite, isList, isRecord} from "../json";
import type {DmrCall} from "../dmr/model";
import type {Settings} from "../model";

export interface NxdnOptions {
  channels: number[];
  ran: number | null;
}

export interface NxdnBatch {
  source: "live" | "test" | "replay";
  referenceTime: string | undefined;
  seconds: number;
  fast: boolean;
  channels: number[];
  calls: DmrCall[];
  frames: number;
  facch: number;
  failed: number;
  rejected: number;
  voice: number;
  filtered: number;
  codes: number[];
  capacity?: never;
}

export const NXDN_WIDTH = 6250;
export const defaultNxdn: NxdnOptions = {channels: [], ran: null};
const frequency = (v: unknown): v is number =>
  finite(v) && Number.isInteger(v) && v >= NXDN_WIDTH && v <= 100e9;

export const validNxdn = (v: unknown): v is NxdnOptions =>
  isRecord(v) &&
  (v.ran === null ||
    (finite(v.ran) && Number.isInteger(v.ran) && v.ran >= 0 && v.ran <= 63)) &&
  isList(v.channels) &&
  v.channels.length <= 7 &&
  v.channels.every(frequency) &&
  new Set(v.channels).size === v.channels.length;

export const parseChannels = (text: string, ran: string): NxdnOptions => {
  const channels = text
    .split(/[,;\s]+/)
    .filter(Boolean)
    .map((item) => {
      if (!/^\d+$/.test(item) && !/^\d+\.\d{1,6}$/.test(item)) {
        throw Error("Enter frequencies in MHz with up to six decimal places.");
      }
      return Math.round(Number(item) * 1e6);
    });
  const value = {channels, ran: ran.trim() === "" ? null : Number(ran)};
  if (!validNxdn(value)) {
    throw Error(
      "Enter up to seven distinct additional channels and a RAN from 0 to 63, or leave RAN blank."
    );
  }
  return value;
};

export const channelsInBand = (s: Settings, width = s.sampleRate): number[] =>
  Array.from(
    new Set([Math.round(s.channel), ...(s.nxdn?.channels ?? [])])
  ).filter((hz) => Math.abs(hz - s.center) + NXDN_WIDTH / 2 <= width / 2);

type ReplayTuning = Pick<Settings, "channel" | "nxdn">;
export const nxdnReplay = (
  s: Settings,
  center: number,
  meta: unknown
): ReplayTuning => {
  const inBand = (hz: number) =>
    Math.abs(hz - center) + NXDN_WIDTH / 2 <= 1200000;
  const global =
    isRecord(meta) && isRecord(meta.global) ? meta.global : undefined;
  const value = global?.["spectrum:nxdn"];
  if (value !== undefined) {
    if (
      !validNxdn(value) ||
      !("channelHz" in value) ||
      !frequency(value.channelHz) ||
      !inBand(value.channelHz)
    ) {
      throw Error("Invalid NXDN channel plan in SigMF recording.");
    }
    return {
      channel: value.channelHz,
      nxdn: {channels: value.channels, ran: value.ran}
    };
  }
  // A labeled, channel-width SigMF interval can identify an RF carrier without
  // implying a radio ID or a call. All signaling still comes from the IQ.
  const carriers = new Set<number>();
  if (isRecord(meta) && isList(meta.annotations)) {
    for (const item of meta.annotations) {
      if (
        !isRecord(item) ||
        typeof item["core:label"] !== "string" ||
        !/^NXDN(?:48)?\b/i.test(item["core:label"])
      ) {
        continue;
      }
      const lo = item["core:freq_lower_edge"];
      const hi = item["core:freq_upper_edge"];
      if (!finite(lo) || !finite(hi) || hi - lo !== NXDN_WIDTH) {
        continue;
      }
      const hz = (lo + hi) / 2;
      if (frequency(hz) && inBand(hz)) {
        carriers.add(hz);
      }
      if (carriers.size === 8) {
        break;
      }
    }
  }
  const [first, ...channels] = carriers;
  if (first !== undefined) {
    return {channel: first, nxdn: {channels, ran: null}};
  }
  return {channel: inBand(s.channel) ? s.channel : center};
};
