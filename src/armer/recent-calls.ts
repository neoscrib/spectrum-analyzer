import { resolveRecentCallEncryption } from "./encryption";
import type { ActiveCall, P25Event } from "./model";
import { validRadioId } from "./radio-aliases";

export const mhz = (hz: number) => (hz ? (hz / 1e6).toFixed(5) : "—");
const radio = (id: number) => (validRadioId(id) ? id : 0);

// Aliases and listen status are derived from the talkgroup and radio IDs.
function sameRow(a: P25Event, b: P25Event) {
  return (
    a.talkgroup === b.talkgroup &&
    mhz(a.frequency) === mhz(b.frequency) &&
    radio(a.source) === radio(b.source) &&
    a.kind === b.kind &&
    a.encrypted === b.encrypted
  );
}

export function updateCallHistory(
  history: P25Event[],
  events: readonly P25Event[],
  calls: readonly ActiveCall[] = [],
) {
  const incoming = events.filter(
    (e) => e.talkgroup > 0 && (e.kind === "grant" || e.kind === "voice"),
  );
  if (
    !incoming.length &&
    !history.some((e) => e.kind === "grant" && e.encrypted === null)
  )
    return history;

  // Assignment IDs identify encryption evidence, but aren't displayed.
  // Compare the resolved rows newest first, then cap the compact history.
  return recentCallRows([...incoming.reverse(), ...history], calls).slice(
    0,
    60,
  );
}

export function recentCallRows(
  history: readonly P25Event[],
  calls: readonly ActiveCall[],
) {
  // A pending grant may now display the same status as its neighbor.
  return resolveRecentCallEncryption(history, calls).filter(
    (e, i, rows) => i === 0 || !sameRow(e, rows[i - 1]),
  );
}
