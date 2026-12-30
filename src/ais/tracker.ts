import type {
  AisPosition,
  AisFields,
  AisMessage,
  AisOptions,
  Vessel
} from "./model";
import {own} from "../own";

const dynamic = new Set([
  "position",
  "sog",
  "cog",
  "heading",
  "rot",
  "rotIndicator",
  "navStatus",
  "accuracy",
  "raim",
  "utcSecond",
  "timestampStatus",
  "radioState",
  "utcDate",
  "altitudeM",
  "offPosition",
  "virtual"
]);
export const aisField = <K extends keyof AisFields>(
  v: Vessel,
  key: K,
  now: number,
  options: AisOptions
): AisFields[K] | undefined => {
  const f = own(v.fields, String(key));
  let ttl;
  if (key === "position") {
    ttl = options.positionSeconds;
  } else if (dynamic.has(key as string)) {
    ttl = Math.min(180, options.positionSeconds);
  } else {
    ttl = options.staticSeconds;
  }
  return f && now - f.at >= 0 && now - f.at <= ttl
    ? (f.value as AisFields[K])
    : undefined;
};
export const aisPosition = (
  v: Vessel,
  now: number,
  options: AisOptions
): AisPosition | undefined => {
  return v.position && aisField(v, "position", now, options)
    ? v.position
    : undefined;
};
/** Source sample time controls merging, field freshness and expiration in both
 * live capture and replay. Late frames cannot overwrite newer field values. */
export class VesselTracker {
  private entries = new Map<string, Vessel>();
  private seen = new Set<string>();
  readonly byType: Record<number, number> = {};
  readonly messages: AisMessage[] = [];
  evicted = 0;
  malformed = 0;
  uniqueCapped = false;
  readonly options: AisOptions;
  constructor(options: AisOptions) {
    this.options = options;
  }
  get unique(): number {
    return this.seen.size;
  }
  clear(): void {
    this.entries.clear();
    this.seen.clear();
    this.messages.length = 0;
    for (const k of Object.keys(this.byType)) {
      Reflect.deleteProperty(this.byType, k);
    }
    this.evicted = 0;
    this.malformed = 0;
    this.uniqueCapped = false;
  }
  discontinuity(): void {
    // Keep historical static reports, but invalidate current navigation/trails.
    for (const v of this.entries.values()) {
      v.position = undefined;
      v.trail = [];
      for (const key of dynamic) {
        Reflect.deleteProperty(v.fields, key);
      }
    }
  }
  ingest(m: AisMessage): void {
    this.byType[m.type] = (this.byType[m.type] ?? 0) + 1;
    this.messages.push(m);
    if (this.messages.length > 128) {
      this.messages.shift();
    }
    if (!m.valid) {
      this.malformed++;
      return;
    }
    if (!this.seen.has(m.mmsi)) {
      if (this.seen.size < 4096) {
        this.seen.add(m.mmsi);
      } else {
        this.uniqueCapped = true;
      }
    }
    // Unknown message bodies do not establish an entity kind or position.
    let v = this.entries.get(m.mmsi);
    if (!v) {
      this.expire(m.seconds);
      if (this.entries.size >= 512) {
        const oldest = [...this.entries.values()].sort(
          (a, b) => a.lastSeen - b.lastSeen
        )[0];
        if (oldest) {
          this.entries.delete(oldest.mmsi);
        }
        this.evicted++;
      }
      v = {
        mmsi: m.mmsi,
        kind: m.kind ?? "unknown",
        firstSeen: m.seconds,
        lastSeen: m.seconds,
        messages: 0,
        channel: m.channel,
        signalDbfs: m.signalDbfs,
        fields: Object.create(null),
        trail: [],
        recent: []
      };
      this.entries.set(m.mmsi, v);
    }
    v.messages++;
    v.recent.push(m);
    if (v.recent.length > 8) {
      v.recent.shift();
    }
    if (m.seconds < v.lastSeen) {
      return;
    }
    v.lastSeen = m.seconds;
    v.channel = m.channel;
    v.signalDbfs = m.signalDbfs;
    if (m.kind) {
      v.kind = m.kind;
    }
    for (const [key, value] of Object.entries(m.data)) {
      const previous = own(v.fields, String(key));
      if (value !== undefined && (!previous || m.seconds >= previous.at)) {
        Reflect.set(v.fields, key, {value, at: m.seconds, type: m.type});
      }
    }
    if (m.data.position !== undefined) {
      if (m.data.position) {
        const p = {...m.data.position, at: m.seconds};
        const previous = v.position;
        v.position = p;
        if (
          !previous ||
          previous.lat !== p.lat ||
          previous.lon !== p.lon ||
          p.at - previous.at >= 30
        ) {
          v.trail.push(p);
        }
      } else {
        v.position = undefined;
      }
    }
    this.pruneTrail(v, m.seconds);
  }
  private pruneTrail(v: Vessel, now: number) {
    v.trail = v.trail
      .filter((p) => now - p.at <= this.options.historySeconds)
      .slice(-256);
  }
  private expire(now: number) {
    for (const [id, v] of this.entries) {
      if (now - v.lastSeen > this.options.expireSeconds) {
        this.entries.delete(id);
        this.evicted++;
      }
    }
  }
  snapshot(now: number): Vessel[] {
    this.expire(now);
    for (const v of this.entries.values()) {
      this.pruneTrail(v, now);
    }
    return [...this.entries.values()].sort((a, b) =>
      a.mmsi.localeCompare(b.mmsi)
    );
  }
}
