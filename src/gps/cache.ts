import {generatedReceiver} from "../sources/provenance";
import type {DecoderInput} from "../meteor/model";
import type {GpsBatch, GpsSignal} from "./model";

const legacyKey = "spectrum-gps-ephemeris-v1";
const keys = {
  l1: "spectrum-gps-ephemeris-l1-v2",
  l2c: "spectrum-gps-ephemeris-l2c-v2"
};
const keyFor = (signal: GpsSignal) => (signal === "l1" ? keys.l1 : keys.l2c);
type Entries = Map<string, string[]>;
const serialize = (entries: Entries) =>
  JSON.stringify(Object.fromEntries(entries));

// Each navigation page is exactly 300 bits, including leading zeros and
// parity/CRC. The optional fourth L2 page carries a more recent clock.
const valid = (
  signal: GpsSignal,
  prn: string,
  pages: unknown
): pages is string[] => {
  return (
    /^[1-9]\d?$/.test(prn) &&
    Number(prn) <= (signal === "l1" ? 32 : 63) &&
    Array.isArray(pages) &&
    (pages.length === 3 || (signal === "l2c" && pages.length === 4)) &&
    pages.every((p) => typeof p === "string" && /^[\da-f]{75}$/i.test(p))
  );
};

const read = (signal: GpsSignal, allowMigration = true): Entries => {
  const entries: Entries = new Map();
  const current = localStorage.getItem(keyFor(signal));
  const migrate = current == null && signal === "l1";
  const raw = migrate ? localStorage.getItem(legacyKey) : current;
  if (!raw || raw.length > 65536) {
    return entries;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return entries;
    }
    for (const [prn, pages] of Object.entries(parsed)) {
      if (
        migrate &&
        Array.isArray(pages) &&
        pages.length === 3 &&
        pages.every((p) => typeof p === "string" && /^[01]{300}$/.test(p))
      ) {
        // Convert one nibble at a time to avoid Number precision loss.
        const hex = pages.map((p: string) =>
          p.replace(/[01]{4}/g, (n) =>
            parseInt(n, 2).toString(16).toUpperCase()
          )
        );
        if (valid(signal, prn, hex)) {
          entries.set(prn, hex);
        }
      } else if (!migrate && valid(signal, prn, pages)) {
        entries.set(prn, pages);
      }
    }
    if (migrate && allowMigration && entries.size) {
      localStorage.setItem(keys.l1, serialize(entries));
      localStorage.removeItem(legacyKey);
    }
  } catch {
    // Malformed data gives a cold start. A failed migration write still
    // leaves the original and the in-memory entries available.
  }
  return entries;
};

export const liveGpsCache = (
  input: DecoderInput,
  connected: boolean,
  signal: GpsSignal
): {current: string; other?: string} | undefined => {
  if (!connected || input.replay || generatedReceiver(input.metadata)) {
    return;
  }
  let current: string;
  try {
    current = serialize(read(signal));
  } catch {
    // Storage can be disabled by browser policy.
    return;
  }
  // The other band supplies search hints only. Reading it must never
  // migrate or delete its entries, or interfere with a same-band restart.
  try {
    const other = read(signal === "l1" ? "l2c" : "l1", false);
    return {current, other: serialize(other)};
  } catch {
    return {current};
  }
};

export const persistGpsCache = ({
  source,
  signal,
  cacheUpdates
}: Pick<GpsBatch, "source" | "signal" | "cacheUpdates">): void => {
  if (source !== "live" || !signal || !cacheUpdates) {
    return;
  }
  try {
    const entries = read(signal);
    for (const [prn, pages] of Object.entries(cacheUpdates)) {
      if (pages === null) {
        entries.delete(prn);
      } else if (valid(signal, prn, pages)) {
        entries.set(prn, pages);
      }
    }
    if (entries.size) {
      localStorage.setItem(keyFor(signal), serialize(entries));
    } else {
      localStorage.removeItem(keyFor(signal));
    }
  } catch {
    // A quota error must never stop reception.
  }
};
