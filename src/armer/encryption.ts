import type { ActiveCall, P25Event } from "./model";

export function encryptionLabel(encrypted: boolean | null): string {
  return encrypted === true
    ? "Encrypted"
    : encrypted === false
      ? "Unencrypted"
      : "Pending";
}

/** Grant updates omit service options. Resolve those rows using evidence from
 * the same receiver assignment, never another call on the same talkgroup. */
export function resolveRecentCallEncryption(
  history: readonly P25Event[],
  calls: readonly ActiveCall[],
): P25Event[] {
  const known = new Map<number, boolean>();
  for (const event of [...history].reverse()) {
    if (event.callId == null) continue;
    if (event.encrypted !== null) known.set(event.callId, event.encrypted);
    else if (event.kind === "voice") known.delete(event.callId);
  }
  for (const call of calls) {
    if (call.callId == null) continue;
    if (call.encrypted === null) known.delete(call.callId);
    else known.set(call.callId, call.encrypted);
  }
  return history.map((event) => {
    if (
      event.kind !== "grant" ||
      event.encrypted !== null ||
      event.callId == null
    )
      return event;
    const encrypted = known.get(event.callId);
    return encrypted === undefined ? event : { ...event, encrypted };
  });
}
