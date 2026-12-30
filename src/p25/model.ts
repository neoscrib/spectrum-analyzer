import type {ControlQuality} from "./quality";
import type {RadioAlias} from "./radio-aliases";

export interface TalkgroupRule {
  id: number;
  max?: number | undefined;
  name: string;
  group: string;
  /** Absent means inherit the default listen setting. */
  listen?: boolean | undefined;
  origin: "manual" | "local" | "radioreference" | "import";
}
export interface P25Policy {
  defaultListen: boolean;
  rules: TalkgroupRule[];
  /** Number of simultaneous voice calls; absent in older saves. */
  maxVoices?: number;
}
export const DEFAULT_VOICE_LIMIT = 4;
export const voiceLimit = (policy: P25Policy): number => {
  return Number.isInteger(policy.maxVoices) &&
    policy.maxVoices! >= 1 &&
    policy.maxVoices! <= 8
    ? policy.maxVoices!
    : DEFAULT_VOICE_LIMIT;
};
export interface P25AudioStream {
  id: number;
  talkgroup: number;
  frequency: number;
}
export interface P25AudioChunk extends P25AudioStream {
  /** Absolute 48 kHz frame index on the capture's sample clock. */
  startFrame: number;
  /** End of the IQ block that produced this chunk, on the same clock. */
  captureFrame: number;
  /** Phase I gate repeats and mutes, excluding intentional silence. */
  concealedFrames: number;
}
export interface P25AudioIssue {
  kind: "late" | "gap" | "backlog" | "concealment";
  time: number;
  talkgroup: number;
  milliseconds: number;
}
export interface P25Config extends P25Policy {
  autoControl?: boolean;
  autoCenter?: boolean;
  systemName?: string | undefined;
  directoryId?: number | undefined;
  radioAliases?: RadioAlias[];
  siteName: string;
  controls: number[];
}
export interface P25Event {
  /** Receiver-session assignment ID, distinct across calls and TDMA slots. */
  callId?: number | undefined;
  kind: string;
  frequency: number;
  talkgroup: number;
  source: number;
  channel: number;
  encrypted: boolean | null;
  message: string;
  nac: number;
  system: number;
  wacn: number;
  rfss: number;
  site: number;
  members: number[];
  corrections: number;
  time: number;
  control?: {
    opcode: number;
    mfid: number;
    text: string;
    station?: {
      callsign: string;
      valid: boolean;
      channel: number;
      frequency: number;
    };
  };
}
export interface P25Stats {
  valid: number;
  invalid: number;
  frames: number;
  voiceFrames: number;
  channels: number;
  seconds: number;
}
export interface P25Status extends P25Stats {
  audioTalkgroup: number;
  audioStreams?: P25AudioStream[];
  voiceLimit?: number;
  controlLocked: boolean;
  quality: ControlQuality;
  information?: SystemInformation | undefined;
  calls?: ActiveCall[];
}
export interface ActiveCall {
  callId?: number;
  channel: number;
  talkgroup: number;
  source: number;
  frequency: number;
  encrypted: boolean | null;
  selected: boolean;
  streamId?: number | null;
  inCapture: boolean;
  phase2: boolean;
  /** Human-facing TDMA slot number (1 or 2); absent for Phase I. */
  slot?: number | null;
  waitingForNetwork?: boolean;
  unsupported?: boolean;
  age: number;
}
export interface ControlChannel {
  id: number;
  downlink: number | null;
  uplink: number | null;
}
export interface SystemSite {
  system: number;
  nac: number;
  rfss: number;
  site: number;
  lra: number;
  flags: number;
  channel: number;
  control: ControlChannel;
}
export interface SystemInformation {
  network: {
    wacn: number;
    system: number;
    nac: number;
    lra: number;
    channel: number;
  } | null;
  site: SystemSite | null;
  primary: ControlChannel | null;
  secondary: ControlChannel[];
  neighbors: SystemSite[];
  bands: {
    id: number;
    base: number;
    bandwidth: number;
    spacing: number;
    offset: number;
    slots: number;
  }[];
  patches: {group: number; members: number[]; expiresIn: number}[];
  station: {callsign: string; valid: boolean; control: ControlChannel} | null;
}
export interface P25Feed {
  status: P25Status | null;
  events: P25Event[];
  timing?: P25AudioIssue[];
}
export interface SeenTalkgroup {
  id: number;
  count: number;
  lastSeen: number;
  frequency: number;
  source?: number;
  encrypted?: boolean | null;
  message?: string;
}
export const ruleKey = (r: Pick<TalkgroupRule, "id" | "max">): string =>
  `${r.id}:${r.max ?? r.id}`;
export const validId = (id: number): boolean =>
  Number.isInteger(id) && id >= 1 && id <= 65535;
export function validateRules(
  rules: unknown
): asserts rules is TalkgroupRule[] {
  if (!Array.isArray(rules) || rules.length > 10000) {
    throw Error("Use at most 10,000 talkgroup rules.");
  }
  const keys = new Set<string>();
  for (const r of rules) {
    if (
      !r ||
      !validId(r.id) ||
      (r.max !== undefined && (!validId(r.max) || r.max < r.id)) ||
      typeof r.name !== "string" ||
      r.name.length > 240 ||
      typeof r.group !== "string" ||
      r.group.length > 240 ||
      (r.listen !== undefined && typeof r.listen !== "boolean") ||
      !["manual", "local", "radioreference", "import"].includes(r.origin)
    ) {
      throw Error("Invalid talkgroup rule. IDs must be 1–65535.");
    }
    const key = ruleKey(r);
    if (keys.has(key)) {
      throw Error(`Duplicate talkgroup rule: ${r.id}.`);
    }
    keys.add(key);
  }
}
export const resolver = (
  policy: P25Policy
): ((id: number) => TalkgroupRule | undefined) => {
  const exact = new Map(
    policy.rules.filter((r) => r.max === undefined).map((r) => [r.id, r])
  );
  const ranges = policy.rules
    .filter((r) => r.max !== undefined)
    .sort((a, b) => a.max! - a.id - (b.max! - b.id));
  return (id: number) =>
    exact.get(id) ?? ranges.find((r) => r.id <= id && id <= r.max!);
};
export const listens = (id: number, policy: P25Policy): boolean => {
  return resolver(policy)(id)?.listen ?? policy.defaultListen;
};
export const policyBitmap = (policy: P25Policy): Uint8Array => {
  validateRules(policy.rules);
  const resolve = resolver(policy);
  const enabled = new Uint8Array(65536);
  for (let id = 1; id <= 65535; id++) {
    // oxlint-disable-next-line security/detect-object-injection -- Talkgroup IDs 1 through 65535 index the fixed policy bitmap.
    enabled[id] = Number(resolve(id)?.listen ?? policy.defaultListen);
  }
  return enabled;
};
export const mergeAliases = (
  existing: TalkgroupRule[],
  incoming: TalkgroupRule[]
): TalkgroupRule[] => {
  validateRules(incoming);
  const map = new Map(existing.map((r) => [ruleKey(r), r]));
  for (const item of incoming) {
    const old = map.get(ruleKey(item));
    if (!old) {
      map.set(ruleKey(item), item);
      continue;
    }
    const preserveName =
      item.origin === "radioreference" &&
      ["manual", "import"].includes(old.origin);
    const aliasMetadata = () => {
      if (item.origin === "radioreference") {
        return {listen: old.listen};
      }
      if (item.listen === undefined) {
        return {listen: old.listen};
      }
      return {};
    };
    map.set(ruleKey(item), {
      ...old,
      ...item,
      ...aliasMetadata(),
      ...(preserveName
        ? {name: old.name, group: old.group, origin: old.origin}
        : {})
    });
  }
  const result = [...map.values()];
  validateRules(result);
  return result;
};
