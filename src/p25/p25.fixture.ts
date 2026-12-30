import type {P25Event, TalkgroupRule} from "./model";

export const rule = (
  id: number,
  listen?: boolean,
  max?: number
): TalkgroupRule => ({
  id,
  max,
  listen,
  name: `Alias & <${id}>`,
  group: 'Group "A"',
  origin: "manual"
});

export const broadcast = (
  opcode: number,
  message: string,
  time = 1,
  mfid = 0
): P25Event => {
  return {
    kind: "control",
    frequency: 853075000,
    talkgroup: 0,
    source: 0,
    channel: 0,
    encrypted: null,
    message,
    nac: 0x40c,
    system: 0,
    wacn: 0,
    rfss: 0,
    site: 0,
    members: [],
    corrections: 0,
    time,
    control: {opcode, mfid, text: message}
  };
};

export const grant: P25Event = {
  kind: "grant",
  frequency: 853312500,
  talkgroup: 24194,
  source: 600075,
  channel: 12,
  encrypted: false,
  message: "Group call",
  nac: 1036,
  system: 1039,
  wacn: 781831,
  rfss: 5,
  site: 75,
  members: [],
  corrections: 0,
  time: 1
};
