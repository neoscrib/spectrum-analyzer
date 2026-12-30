import type {ScanReport} from "./discovery";
import {validChannels} from "./monitor";
import type {P25AudioChunk} from "../p25/model";
import type {P25Mix} from "../p25/audio";
import {
  validatePlan,
  type CapacityPlan,
  type CapacityMessage,
  type CapacityStatus
} from "./capacity";
import type {ReceiverLocation} from "../adsb/model";

export interface DmrOptions {
  channels?: number[];
  capacity?: CapacityPlan;
  classify: boolean;
  stale: number;
  retention: number;
  limit: number;
  network: number;
  groupNetwork: number;
  receiver: ReceiverLocation | null;
}
export const dmrDefaults: DmrOptions = {
  classify: true,
  stale: 60,
  retention: 600,
  limit: 256,
  network: 0,
  groupNetwork: 0,
  receiver: null
};
export const validateDmr = (o: DmrOptions): void => {
  if (o?.channels !== undefined && !validChannels(o.channels)) {
    throw Error("Invalid DMR additional frequencies.");
  }
  if (o?.capacity !== undefined) {
    validatePlan(o.capacity);
  }
  const inRange = (v: number, l: number, h: number) =>
    Number.isInteger(v) && v >= l && v <= h;
  if (
    !o ||
    typeof o.classify !== "boolean" ||
    !inRange(o.stale, 1, 3600) ||
    !inRange(o.retention, o.stale, 86400) ||
    !inRange(o.limit, 16, 1024)
  ) {
    throw Error(
      "Choose a stale interval of 1–3600 seconds, retention at least as long (up to one day) and 16–1024 records."
    );
  }
  if (
    !inRange(o.network, 0, 222) ||
    (o.groupNetwork !== 0 && !inRange(o.groupNetwork, 224, 239))
  ) {
    throw Error(
      "Choose a radio network from 1–222 and group network from 224–239, or leave blank."
    );
  }
  if (
    o.receiver !== null &&
    (!Number.isFinite(o.receiver.lat) ||
      !Number.isFinite(o.receiver.lon) ||
      Math.abs(o.receiver.lat) > 85 ||
      Math.abs(o.receiver.lon) > 180)
  ) {
    throw Error("Check receiver coordinates (latitude ±85°, longitude ±180°).");
  }
};
export type Position = {
  Lat: number;
  Lon: number;
  UTC?: string;
  ElapsedCode?: number;
  Altitude?: number;
  Heading?: number;
  Radius?: number;
  Accuracy?: string;
  Speed?: number;
};
export interface DmrEvent {
  Frequency?: number;
  Control?: CapacityMessage;
  Voice?: VoiceInfo;
  At: number;
  Slot: number;
  Color?: number;
  Burst: string;
  State: string;
  Errors: number;
  SyncDistance: number;
  Header?:
    | {
        Format: string;
        SAP: number;
        Service: string;
        Source: number;
        Destination: number;
        Group: boolean;
        Blocks: number;
        Sequence?: number;
        FSN?: number;
        UDT?: number;
        Detail?: string;
      }
    | undefined;
  Reason?: string;
  PayloadBytes?: number;
  IP?: string | undefined;
  Transport?: {
    Kind: string;
    ID?: number;
    Source?: string;
    Destination?: string;
    Protocol?: number;
    SourcePort?: number;
    DestinationPort?: number;
    Integrity?: string;
    Compression?: string;
  };
  App?: {
    Protocol: string;
    Confidence: "unknown" | "probable" | "ambiguous" | "confirmed";
    Message?: string;
    Note?: string;
    Fields?: unknown;
    Evidence: string;
    Position?: Position;
  };
}
export interface Observation extends ReceiverLocation {
  id: string;
  protocol: string;
  radio: number;
  at: number;
  receivedUTC?: string | undefined;
  positionUTC?: string | undefined;
  elapsedCode?: number | undefined;
  frequency: number;
  slot: number;
  color?: number | undefined;
  speed?: number | undefined;
  heading?: number | undefined;
  altitude?: number | undefined;
  accuracy?: string | undefined;
  radius?: number | undefined;
  status: string;
  validated: true;
}
export interface DmrBatch {
  /** Independent receivers, in audio channel order. No site numbering implied. */
  monitoredHz?: number[];
  discovery?: ScanReport | undefined;
  capacity?: CapacityStatus;
  calls?: DmrCall[] | undefined;
  fast?: boolean;
  seconds: number;
  source: "live" | "test" | "replay";
  referenceTime?: string | undefined;
  frequency: number;
  events: DmrEvent[];
  observations: Observation[];
  bursts: number;
  packets: number;
  rejected: number;
  privacy: number;
  protected: number;
  unsupported: number;
  processingMs: number;
}
export const receiveUTC = (
  reference: string | undefined,
  at: number
): string | undefined => {
  if (reference === undefined) {
    return;
  }
  const ms = Date.parse(reference) + at * 1000;
  if (Number.isFinite(ms) && Math.abs(ms) <= 8640000000000000) {
    return new Date(ms).toISOString();
  }
};
export const observation = (
  e: DmrEvent,
  frequency: number,
  reference?: string
): Observation | undefined => {
  const a = e.App;
  const p = a?.Position;
  const h = e.Header;
  if (
    e.State !== "verified" ||
    a?.Confidence !== "confirmed" ||
    !h?.Source ||
    !p ||
    !Number.isFinite(p.Lat) ||
    !Number.isFinite(p.Lon) ||
    Math.abs(p.Lat) > 90 ||
    Math.abs(p.Lon) > 180
  ) {
    return;
  }
  return {
    id: String(h.Source),
    radio: h.Source,
    protocol: a.Protocol,
    frequency,
    slot: e.Slot,
    color: e.Color,
    at: e.At,
    receivedUTC: receiveUTC(reference, e.At),
    positionUTC: p.UTC,
    elapsedCode: p.ElapsedCode,
    lat: p.Lat,
    lon: p.Lon,
    speed: p.Speed,
    heading: p.Heading,
    altitude: p.Altitude,
    radius: p.Radius,
    accuracy: p.Accuracy,
    status: a.Message ?? a.Protocol,
    validated: true
  };
};
export class History {
  events: DmrEvent[] = [];
  observations: Observation[] = [];
  bursts = 0;
  packets = 0;
  rejected = 0;
  privacy = 0;
  protected = 0;
  unsupported = 0;
  private hexChars = 0;
  constructor(
    private o: DmrOptions,
    private freq: number
  ) {}
  add(e: DmrEvent, reference?: string): void {
    if (e.Burst !== "Assembly") {
      this.bursts++;
    }
    if (
      e.State === "verified" ||
      e.State === "IP fragment" ||
      e.State === "fragment"
    ) {
      this.packets++;
    }
    if (["rejected", "incomplete"].includes(e.State)) {
      this.rejected++;
    }
    if (e.State === "privacy") {
      this.privacy++;
    }
    if (e.State === "protected") {
      this.protected++;
    }
    if (e.State === "unsupported") {
      this.unsupported++;
    }
    const pos = observation(e, e.Frequency ?? this.freq, reference);
    if (pos) {
      this.observations.push(pos);
    }
    this.events.push(e);
    this.hexChars += e.IP?.length ?? 0;
    this.trim(e.At);
  }
  trim(now: number): void {
    const cutoff = now - this.o.retention;
    // A small limit on retained IP bytes also caps the size of cross-worker snapshots.
    while (
      this.events.length &&
      (this.events.length > this.o.limit ||
        this.events[0]!.At <= cutoff ||
        this.hexChars > 2 * 1024 * 1024)
    ) {
      this.hexChars -= this.events.shift()!.IP?.length ?? 0;
    }
    while (
      this.observations.length &&
      (this.observations.length > this.o.limit ||
        this.observations[0]!.at <= cutoff)
    ) {
      this.observations.shift();
    }
  }
}
export const groupFleet = (
  history: Observation[],
  now: number,
  options: DmrOptions
): {latest: Observation; trail: Observation[]; stale: boolean}[] => {
  const groups = new Map<string, Observation[]>();
  for (const v of history) {
    if (now - v.at >= options.retention) {
      continue;
    }
    const trail = groups.get(v.id) ?? [];
    const prev = trail.at(-1);
    if (
      prev?.positionUTC &&
      v.positionUTC &&
      Date.parse(v.positionUTC) < Date.parse(prev.positionUTC)
    ) {
      continue;
    }
    trail.push(v);
    groups.set(v.id, trail);
  }
  return Array.from(groups.values(), (trail) => {
    const latest = trail.at(-1)!;
    const age =
      latest.receivedUTC && latest.positionUTC
        ? (Date.parse(latest.receivedUTC) - Date.parse(latest.positionUTC)) /
          1000
        : 0;
    return {
      latest,
      trail,
      // LIP only supplies an age bucket. Don't call it fresh if that
      // bucket could already be older than the configured threshold.
      stale:
        age < -60 ||
        now -
          latest.at +
          Math.max(
            0,
            age,
            latest.elapsedCode === undefined
              ? 0
              : ([5, 300, 1800][latest.elapsedCode] ?? Infinity)
          ) >=
          options.stale
    };
  });
};

export const suppressionLabels = {
  privacy: "Privacy indicated",
  protected: "Protected",
  unsupported: "Unsupported"
};
export const eventLabel = (state: string): string => {
  if (state === "clear") {
    return "Unencrypted";
  }
  return Object.hasOwn(suppressionLabels, state)
    ? suppressionLabels[state as keyof typeof suppressionLabels]
    : state;
};
export interface VoiceInfo {
  ID: number;
  Target: number;
  Source: number;
  Lane: number;
  Group: boolean;
  Suppression?: keyof typeof suppressionLabels;
  Reason?: string;
  Emergency: boolean;
  End: boolean;
  Alias?: string;
}
export interface DmrCall extends VoiceInfo {
  frequency: number;
  start: number;
  last: number;
  slot: number;
  color?: number | undefined;
  bursts: number;
  concealed: number;
}
export type DmrAudioChunk = P25AudioChunk & {
  dmrSlot: number;
  group: boolean;
};
export interface DmrControls {
  mix: P25Mix;
  listen: Record<number, boolean>;
  defaultListen: boolean;
  privateCalls: boolean;
}
