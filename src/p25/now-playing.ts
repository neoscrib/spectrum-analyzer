import type {ActiveCall, P25AudioStream} from "./model";
import {audibleTalkgroup, DEFAULT_P25_MIX, type P25Mix} from "./audio";

export type CallState =
  | "playing"
  | "paused"
  | "receiving"
  | "active"
  | "muted"
  | "encrypted"
  | "outside"
  | "unresolved"
  | "network"
  | "unsupported"
  | "unknown";
export const callLabels: Record<CallState, string> = {
  playing: "Playing",
  paused: "Audio paused",
  receiving: "Receiving",
  active: "Waiting for voice slot",
  muted: "Muted",
  encrypted: "Encrypted",
  outside: "Outside capture",
  unresolved: "Band plan pending",
  unsupported: "Unsupported channel mode",
  network: "Waiting for network identity",
  unknown: "Encryption pending"
};
export const callState = (
  call: ActiveCall,
  audioStreams: readonly P25AudioStream[] | number,
  playing: boolean,
  listening: boolean,
  mix: P25Mix = DEFAULT_P25_MIX
): CallState => {
  if (call.encrypted === true) {
    return "encrypted";
  }
  if (!listening || !audibleTalkgroup(call.talkgroup, mix)) {
    return "muted";
  }
  if (!call.frequency) {
    return "unresolved";
  }
  if (call.unsupported) {
    return "unsupported";
  }
  if (call.waitingForNetwork) {
    return "network";
  }
  if (!call.inCapture) {
    return "outside";
  }
  if (call.encrypted === null) {
    return "unknown";
  }
  const hasAudio =
    typeof audioStreams === "number"
      ? call.talkgroup === audioStreams
      : audioStreams.some(
          (s) =>
            s.talkgroup === call.talkgroup &&
            s.frequency === call.frequency &&
            (call.streamId == null || call.streamId === s.id)
        );
  if (call.selected && hasAudio) {
    return playing ? "playing" : "paused";
  }
  return call.selected ? "receiving" : "active";
};
