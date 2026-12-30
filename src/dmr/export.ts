import {
  type DmrCall,
  receiveUTC,
  type DmrBatch,
  type DmrEvent,
  type Observation
} from "./model";

export type DmrDiagnostics = Omit<DmrBatch, "calls" | "events"> & {
  version: 1;
  calls: (DmrCall & {Protected: boolean; Unsupported: boolean})[] | undefined;
  events: ReturnType<typeof diagnostic>[];
};

export type EventDiagnostic = Omit<DmrEvent, "IP"> & {
  receivedUTC: ReturnType<typeof receiveUTC>;
  ipBytes: number | undefined;
};

export interface FleetGeoJson {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    geometry: {type: "Point"; coordinates: [number, number]};
    properties: Omit<Observation, "lat" | "lon"> & {label: string | undefined};
  }[];
}

export const geojson = (
  data: Observation[],
  labels: Record<string, string>
): FleetGeoJson => {
  return {
    type: "FeatureCollection",
    features: data.map(({lat, lon, ...properties}) => ({
      type: "Feature",
      geometry: {type: "Point", coordinates: [lon, lat]},
      properties: {...properties, label: labels[properties.id]}
    }))
  };
};
// Keep payloads (which can contain text and registration credentials) out of
// the diagnostic file. Complete plaintext IP is a separate, explicit export.
export const diagnostic = (
  e: DmrEvent,
  reference?: string
): EventDiagnostic => {
  const {IP, ...fields} = e;
  return {
    ...fields,
    receivedUTC: receiveUTC(reference, e.At),
    ipBytes: IP?.length === undefined ? undefined : IP.length / 2
  };
};
export const diagnostics = (b: DmrBatch): DmrDiagnostics => {
  const {observations, events, ...summary} = b;
  return {
    version: 1,
    ...summary,
    // Preserve the legacy flags for consumers of version 1 diagnostics.
    calls: b.calls?.map((c) => ({
      ...c,
      Protected: c.Suppression === "privacy" || c.Suppression === "protected",
      Unsupported: c.Suppression === "unsupported"
    })),
    observations,
    events: events.map((e) => diagnostic(e, b.referenceTime))
  };
};
const micros = (iso: string) => {
  const extra =
    iso
      .match(/\.(\d+)/)?.[1]
      ?.slice(3, 6)
      .padEnd(3, "0") ?? "0";
  return Date.parse(iso) * 1000 + Number(extra);
};
export const canExport = (e: DmrEvent, reference?: string): boolean => {
  if (
    !reference ||
    e.State !== "verified" ||
    !e.IP ||
    !e.Transport?.Integrity
  ) {
    return false;
  }
  const us = micros(reference) + Math.round(e.At * 1e6);
  return us >= 0 && us < 4294967296e6;
};
// Classic little-endian microsecond PCAP, LINKTYPE_RAW (101). No L2 header.
export const pcap = (b: DmrBatch): Blob => {
  const events = b.events.filter((e) => canExport(e, b.referenceTime));
  if (!events.length) {
    throw Error("No timestamped, verified IPv4 packets");
  }
  const epoch = micros(b.referenceTime!);
  const out = new Uint8Array(
    24 + events.reduce((n, e) => n + 16 + e.IP!.length / 2, 0)
  );
  const v = new DataView(out.buffer);
  v.setUint32(0, 0xa1b2c3d4, true);
  v.setUint16(4, 2, true);
  v.setUint16(6, 4, true);
  v.setUint32(16, 65535, true);
  v.setUint32(20, 101, true);
  let pos = 24;
  for (const e of events) {
    const us = epoch + Math.round(e.At * 1e6);
    const hex = e.IP!;
    const n = hex.length / 2;
    v.setUint32(pos, Math.floor(us / 1e6), true);
    v.setUint32(pos + 4, us % 1e6, true);
    v.setUint32(pos + 8, n, true);
    v.setUint32(pos + 12, n, true);
    pos += 16;
    for (let i = 0; i < hex.length; i += 2) {
      out[pos++] = parseInt(hex.slice(i, i + 2), 16);
    }
  }
  return new Blob([out], {type: "application/vnd.tcpdump.pcap"});
};
