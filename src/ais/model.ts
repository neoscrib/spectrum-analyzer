import type {ReceiverLocation} from "../adsb/model";

export const AIS_CENTER = 162000000;
export const AIS_CHANNELS = {A: 161975000, B: 162025000} as const;
export interface AisOptions {
  channels: "both" | "A" | "B";
  receiver: ReceiverLocation | null;
  expireSeconds: number;
  positionSeconds: number;
  staticSeconds: number;
  historySeconds: number;
  rangeNm: number;
}
export const aisDefaults: AisOptions = {
  channels: "both",
  receiver: null,
  expireSeconds: 1200,
  positionSeconds: 180,
  staticSeconds: 21600,
  historySeconds: 1200,
  rangeNm: 25
};
export const validateAis = (o: AisOptions): void => {
  if (
    !o ||
    !["both", "A", "B"].includes(o.channels) ||
    !Number.isFinite(o.expireSeconds) ||
    o.expireSeconds < 60 ||
    o.expireSeconds > 86400 ||
    !Number.isFinite(o.positionSeconds) ||
    o.positionSeconds < 10 ||
    o.positionSeconds > 3600 ||
    !Number.isFinite(o.staticSeconds) ||
    o.staticSeconds < 60 ||
    o.staticSeconds > 86400 ||
    !Number.isFinite(o.historySeconds) ||
    o.historySeconds < 60 ||
    o.historySeconds > 86400 ||
    !Number.isFinite(o.rangeNm) ||
    o.rangeNm < 1 ||
    o.rangeNm > 200
  ) {
    throw Error(
      "Choose valid AIS expiration, freshness, trail and range settings."
    );
  }
  if (
    o.receiver &&
    (!Number.isFinite(o.receiver.lat) ||
      Math.abs(o.receiver.lat) > 85 ||
      !Number.isFinite(o.receiver.lon) ||
      Math.abs(o.receiver.lon) > 180)
  ) {
    throw Error(
      "Receiver coordinates must be within ±85° latitude and ±180° longitude."
    );
  }
};
export interface AisRawFrame {
  channel: "A" | "B";
  sample: number;
  seconds: number;
  bits: number;
  hex: string;
  fcsHex: string;
  fcsValid: true;
  frequencyOffsetHz: number;
  signalDbfs: number;
}
export type AisKind = "ship" | "base" | "aid" | "sar" | "unknown";
export interface AisFields {
  position?: ReceiverLocation | null;
  sog?: number | null;
  cog?: number | null;
  heading?: number | null;
  rot?: number | null;
  rotIndicator?: string;
  navStatus?: number | null;
  name?: string | null;
  callsign?: string | null;
  imo?: number | null;
  shipType?: number | null;
  destination?: string | null;
  eta?: {
    month: number | null;
    day: number | null;
    hour: number | null;
    minute: number | null;
  } | null;
  dimensions?: {
    bow: number;
    stern: number;
    port: number;
    starboard: number;
  } | null;
  accuracy?: boolean;
  raim?: boolean;
  utcSecond?: number | null;
  radioState?: number;
  [key: string]: unknown;
}
export interface AisMessage extends AisRawFrame {
  type: number;
  repeat: number;
  mmsi: string;
  kind?: AisKind;
  description: string;
  supported: boolean;
  valid: boolean;
  warnings: string[];
  data: AisFields;
}
export interface AisPosition extends ReceiverLocation {
  at: number;
}
export interface Vessel {
  mmsi: string;
  kind: AisKind;
  firstSeen: number;
  lastSeen: number;
  messages: number;
  channel: "A" | "B";
  signalDbfs: number;
  fields: Record<string, {value: unknown; at: number; type: number}>;
  position?: AisPosition | undefined;
  trail: AisPosition[];
  recent: AisMessage[];
}
export interface AisChannelStats {
  channel: "A" | "B";
  valid: number;
  rejectedFcs: number;
  preambles: number;
  flags: number;
  stuffingFailures: number;
  framingFailures: number;
  frequencyOffsetHz: number | null;
}
export interface AisStats {
  samples: number;
  discontinuities: number;
  dropped: number;
  decimation: number;
  channels: AisChannelStats[];
  processingMs: number;
  byType: Record<number, number>;
  unique: number;
  active: number;
  positioned: number;
  evicted: number;
  malformed: number;
}
export interface AisBatch {
  seconds: number;
  vessels: Vessel[];
  messages: AisMessage[];
  stats: AisStats;
  source: "live" | "test" | "replay";
  referenceTime?: string | undefined;
  input: Record<string, unknown>;
}
export const navStatuses = [
  "Under way · engine",
  "At anchor",
  "Not under command",
  "Restricted manoeuvrability",
  "Constrained by draught",
  "Moored",
  "Aground",
  "Fishing",
  "Under way · sailing",
  "Reserved (9)",
  "Reserved (10)",
  "Towing astern",
  "Pushing/towing alongside",
  "Reserved (13)",
  "AIS-SART",
  "Not defined"
];
export const vesselType = (n: number | null | undefined): string => {
  if (n == null || n === 0) {
    return "Not reported";
  }
  if (n >= 20 && n < 30) {
    return "Wing in ground";
  }
  if (n >= 40 && n < 50) {
    return "High-speed craft";
  }
  if (n >= 60 && n < 70) {
    return "Passenger";
  }
  if (n >= 70 && n < 80) {
    return "Cargo";
  }
  if (n >= 80 && n < 90) {
    return "Tanker";
  }
  return shipTypes.get(n) ?? `Other (${n})`;
};

const shipTypes = new Map<number, string>([
  [30, "Fishing"],
  [31, "Towing"],
  [32, "Towing (large)"],
  [33, "Dredging"],
  [34, "Diving"],
  [35, "Military"],
  [36, "Sailing"],
  [37, "Pleasure craft"],
  [50, "Pilot"],
  [51, "SAR"],
  [52, "Tug"],
  [53, "Port tender"],
  [54, "Anti-pollution"],
  [55, "Law enforcement"],
  [58, "Medical"],
  [59, "Special craft"]
]);
