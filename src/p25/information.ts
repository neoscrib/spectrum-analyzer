import type {P25Event} from "./model";

export interface ControlAnnouncement {
  key: string;
  event: P25Event;
  count: number;
}
export interface ControlInformation {
  announcements: ControlAnnouncement[];
  /** Browser receipt time, independent of the RF stream clock. */
  lastSeenByOpcode: Record<string, number>;
}
export const emptyInformation = (): ControlInformation => ({
  announcements: [],
  lastSeenByOpcode: {}
});
export const BROADCAST_HEARTBEAT_MS = 450;
export const opcodeKey = (control: {opcode: number; mfid: number}): string =>
  `${control.mfid}:${control.opcode}`;
export const sortAnnouncements = (
  announcements: readonly ControlAnnouncement[]
): ControlAnnouncement[] => {
  return [...announcements].sort(
    (a, b) =>
      a.event.control!.opcode - b.event.control!.opcode ||
      a.event.control!.mfid - b.event.control!.mfid ||
      a.key.localeCompare(b.key)
  );
};
const broadcastOpcodes = new Set([
  0x29, 0x30, 0x33, 0x34, 0x35, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d
]);
export const updateInformation = (
  previous: ControlInformation,
  events: P25Event[],
  receivedAt = Date.now()
): ControlInformation => {
  const announcements = [...previous.announcements];
  const lastSeenByOpcode = {...previous.lastSeenByOpcode};
  for (const event of events) {
    const c = event.control;
    if (event.kind !== "control" || !c) {
      continue;
    }
    if (
      !(c.mfid === 0 && broadcastOpcodes.has(c.opcode)) &&
      !(c.mfid === 0x90 && c.opcode === 0x0b)
    ) {
      continue;
    }
    const key = `${c.mfid}:${c.opcode}:${event.message}`;
    lastSeenByOpcode[opcodeKey(c)] = receivedAt;
    const index = announcements.findIndex((a) => a.key === key);
    const count = index < 0 ? 1 : announcements.splice(index, 1)[0]!.count + 1;
    announcements.unshift({key, event, count});
    announcements.length = Math.min(announcements.length, 24);
  }
  return {announcements, lastSeenByOpcode};
};
