import type {ActiveCall, P25Event} from "./model";
import {validRadioId} from "./radio-aliases";

export const mhz = (hz: number): string => (hz ? (hz / 1e6).toFixed(5) : "—");
const HISTORY_LIMIT = 60;
const STALE_SECONDS = 3;

export interface RecentCall {
  /** One receiver assignment can carry several successive talkers. */
  id: number;
  callId?: number | undefined;
  channel: number;
  frequency: number;
  talkgroup: number;
  source: number;
  kind: "grant" | "voice";
  encrypted: boolean | null;
  message: string;
  startedUtc: string;
  /** Observed extent on the receiver sample clock, in seconds. */
  start: number;
  end: number;
}

const sameAssignment = (row: RecentCall, event: P25Event) => {
  if (event.callId != null) {
    return row.callId === event.callId;
  }
  // Unassigned frames must never borrow a known assignment's identity.
  return (
    row.callId == null &&
    row.channel === event.channel &&
    row.frequency === event.frequency &&
    row.talkgroup === event.talkgroup
  );
};

export const updateCallHistory = (
  history: RecentCall[],
  events: readonly P25Event[],
  sessionStartMs: number,
  calls: readonly ActiveCall[] = []
): RecentCall[] => {
  let rows = history;
  for (const event of events) {
    if (
      event.talkgroup <= 0 ||
      (event.kind !== "grant" && event.kind !== "voice")
    ) {
      continue;
    }

    if (rows === history) {
      rows = history.slice();
    }
    // Check only the latest talker on this assignment. A → B → A is three
    // transmissions, even if other channels were active between observations.
    const index = rows.findIndex((row) => sameAssignment(row, event));
    const row = index < 0 ? undefined : rows.at(index);
    const source = validRadioId(event.source) ? event.source : 0;
    if (
      !row ||
      row.talkgroup !== event.talkgroup ||
      (row.frequency && event.frequency && row.frequency !== event.frequency) ||
      (source && row.source && source !== row.source) ||
      event.time - row.end > STALE_SECONDS
    ) {
      rows.unshift({
        id: (rows[0]?.id ?? 0) + 1,
        callId: event.callId,
        channel: event.channel,
        frequency: event.frequency,
        talkgroup: event.talkgroup,
        source,
        kind: event.kind,
        encrypted: event.encrypted,
        message: event.message,
        startedUtc: new Date(sessionStartMs + event.time * 1000).toISOString(),
        start: event.time,
        end: event.time
      });
      if (rows.length > HISTORY_LIMIT) {
        rows.pop();
      }
      continue;
    }

    // Once traffic frames arrive, only they can extend the duration. A
    // trailing grant can still identify the radio without reverting the row.
    const trailingGrant = row.kind === "voice" && event.kind === "grant";
    rows.splice(index, 1, {
      ...row,
      frequency: event.frequency || row.frequency,
      source: source || row.source,
      kind: trailingGrant ? row.kind : event.kind,
      message: trailingGrant ? row.message : event.message,
      end: trailingGrant ? row.end : event.time,
      // Grant updates omit service options. A voice frame can explicitly
      // withdraw encryption confirmation and must then display Pending.
      encrypted:
        event.kind === "grant"
          ? (event.encrypted ?? row.encrypted)
          : event.encrypted
    });
  }

  // An active snapshot can resolve a pending grant before the next frame.
  // Never update an earlier talker who used the same assignment.
  for (const call of calls) {
    if (call.callId == null) {
      continue;
    }
    const index = rows.findIndex((row) => row.callId === call.callId);
    const row = index < 0 ? undefined : rows.at(index);
    if (
      !row ||
      (row.source && validRadioId(call.source) && row.source !== call.source)
    ) {
      continue;
    }
    const source = row.source || (validRadioId(call.source) ? call.source : 0);
    const encrypted =
      row.kind === "grant" ? (row.encrypted ?? call.encrypted) : row.encrypted;
    if (source !== row.source || encrypted !== row.encrypted) {
      if (rows === history) {
        rows = history.slice();
      }
      rows.splice(index, 1, {...row, source, encrypted});
    }
  }
  return rows;
};
