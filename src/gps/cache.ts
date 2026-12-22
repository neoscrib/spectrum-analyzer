import { generatedReceiver } from "../sources/provenance";
import type { DecoderInput } from "../meteor/model";
import type { GpsBatch } from "./model";

const key = "spectrum-gps-ephemeris-v1";

// Keep only the three 300-bit LNAV subframes per PRN. Rust validates the
// transmitted words, issue numbers, health and absolute age on every load.
function read() {
  const entries: Record<string, string[]> = {};
  const raw = localStorage.getItem(key);
  if (!raw || raw.length > 65536) return entries;
  try {
    const parsed = JSON.parse(raw);
    for (let prn = 1; prn <= 32; prn++) {
      const bits = parsed?.[prn];
      if (
        Array.isArray(bits) &&
        bits.length === 3 &&
        bits.every((s) => typeof s === "string" && /^[01]{300}$/.test(s))
      )
        entries[prn] = bits;
    }
  } catch {
    // A malformed cache is a cold start.
  }
  return entries;
}

export function liveGpsCache(input: DecoderInput, connected: boolean) {
  if (!connected || input.replay || generatedReceiver(input.metadata)) return;
  try {
    return JSON.stringify(read());
  } catch {
    // Storage can be disabled by browser policy.
    return;
  }
}

export function persistGpsCache(
  batch: Pick<GpsBatch, "source" | "cacheUpdates">,
) {
  if (batch.source !== "live" || !batch.cacheUpdates) return;
  try {
    const entries = read();
    for (const [prn, bits] of Object.entries(batch.cacheUpdates)) {
      if (bits) entries[prn] = bits;
      else delete entries[prn];
    }
    if (Object.keys(entries).length)
      localStorage.setItem(key, JSON.stringify(entries));
    else localStorage.removeItem(key);
  } catch {
    // A quota error must never stop reception.
  }
}
