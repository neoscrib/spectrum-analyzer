import type { ControlQuality } from "./quality";
import { validateRadioAliases, type RadioAlias } from "./radio-aliases";
export interface TalkgroupRule {
  id: number;
  max?: number;
  name: string;
  group: string;
  /** Absent means inherit the default listen setting. */
  listen?: boolean;
  origin: "manual" | "local" | "radioreference" | "import";
}
export interface ArmerPolicy {
  defaultListen: boolean;
  rules: TalkgroupRule[];
  /** Number of simultaneous voice calls; absent in older saves. */
  maxVoices?: number;
}
export const DEFAULT_VOICE_LIMIT = 4;
export function voiceLimit(policy: ArmerPolicy): number {
  return Number.isInteger(policy.maxVoices) &&
    policy.maxVoices! >= 1 &&
    policy.maxVoices! <= 8
    ? policy.maxVoices!
    : DEFAULT_VOICE_LIMIT;
}
export interface ArmerAudioStream {
  id: number;
  talkgroup: number;
  frequency: number;
}
export interface ArmerAudioChunk extends ArmerAudioStream {
  /** Absolute 48 kHz frame index on the capture's sample clock. */
  startFrame: number;
  /** End of the IQ block that produced this chunk, on the same clock. */
  captureFrame: number;
  /** Phase I gate repeats and mutes, excluding intentional silence. */
  concealedFrames: number;
}
export interface ArmerAudioIssue {
  kind: "late" | "gap" | "backlog" | "concealment";
  time: number;
  talkgroup: number;
  milliseconds: number;
}
export interface ArmerConfig extends ArmerPolicy {
  autoControl?: boolean;
  radioAliases?: RadioAlias[];
  siteName: string;
  controls: number[];
}
export interface P25Event {
  /** Receiver-session assignment ID, distinct across calls and TDMA slots. */
  callId?: number;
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
export interface ArmerStatus extends P25Stats {
  audioTalkgroup: number;
  audioStreams?: ArmerAudioStream[];
  voiceLimit?: number;
  controlLocked: boolean;
  quality: ControlQuality;
  information?: SystemInformation;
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
  patches: { group: number; members: number[]; expiresIn: number }[];
  station: { callsign: string; valid: boolean; control: ControlChannel } | null;
}
export interface ArmerFeed {
  status: ArmerStatus | null;
  events: P25Event[];
  timing?: ArmerAudioIssue[];
}
export interface SeenTalkgroup {
  id: number;
  count: number;
  lastSeen: number;
  frequency: number;
  source: number;
  encrypted: boolean | null;
  message: string;
}
export const ruleKey = (r: Pick<TalkgroupRule, "id" | "max">) =>
  `${r.id}:${r.max ?? r.id}`;
export const validId = (id: number) =>
  Number.isInteger(id) && id >= 1 && id <= 65535;
export function validateRules(
  rules: unknown,
): asserts rules is TalkgroupRule[] {
  if (!Array.isArray(rules) || rules.length > 10000)
    throw Error("Use at most 10,000 talkgroup rules.");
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
    )
      throw Error("Invalid talkgroup rule. IDs must be 1–65535.");
    const key = ruleKey(r);
    if (keys.has(key)) throw Error(`Duplicate talkgroup rule: ${r.id}.`);
    keys.add(key);
  }
}
export function resolver(policy: ArmerPolicy) {
  const exact = new Map(
    policy.rules.filter((r) => r.max === undefined).map((r) => [r.id, r]),
  );
  const ranges = policy.rules
    .filter((r) => r.max !== undefined)
    .sort((a, b) => a.max! - a.id - (b.max! - b.id));
  return (id: number) =>
    exact.get(id) ?? ranges.find((r) => r.id <= id && id <= r.max!);
}
export function listens(id: number, policy: ArmerPolicy): boolean {
  return resolver(policy)(id)?.listen ?? policy.defaultListen;
}
export function policyBitmap(policy: ArmerPolicy): Uint8Array {
  validateRules(policy.rules);
  const resolve = resolver(policy),
    enabled = new Uint8Array(65536);
  for (let id = 1; id <= 65535; id++)
    enabled[id] = Number(resolve(id)?.listen ?? policy.defaultListen);
  return enabled;
}
export function mergeAliases(
  existing: TalkgroupRule[],
  incoming: TalkgroupRule[],
): TalkgroupRule[] {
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
    map.set(ruleKey(item), {
      ...old,
      ...item,
      ...(item.origin === "radioreference"
        ? { listen: old.listen }
        : item.listen === undefined
          ? { listen: old.listen }
          : {}),
      ...(preserveName
        ? { name: old.name, group: old.group, origin: old.origin }
        : {}),
    });
  }
  const result = [...map.values()];
  validateRules(result);
  return result;
}
export const STARTER_CONFIG: ArmerConfig = {
  radioAliases: [],
  defaultListen: true,
  siteName: "Ogilvie 5-75",
  controls: [853075000, 853875000],
  rules: [],
};
export function loadArmerConfig(starter: TalkgroupRule[]): ArmerConfig {
  try {
    const data = JSON.parse(
      localStorage.getItem("spectrum-armer-v1") ?? "null",
    );
    if (!data) return { ...STARTER_CONFIG, rules: starter };
    validateRules(data.rules);
    validateRadioAliases(data.radioAliases ?? []);
    if (
      typeof data.defaultListen !== "boolean" ||
      typeof data.siteName !== "string" ||
      data.siteName.length > 160 ||
      !Array.isArray(data.controls) ||
      !data.controls.length ||
      data.controls.length > 32 ||
      !data.controls.every(
        (n: number) => Number.isInteger(n) && n >= 24e6 && n <= 1766e6,
      )
    )
      throw Error("Invalid saved ARMER settings.");
    return {
      ...data,
      autoControl: data.autoControl === true,
      radioAliases: data.radioAliases ?? [],
      maxVoices: voiceLimit(data),
    };
  } catch {
    return { ...STARTER_CONFIG, rules: starter };
  }
}
