import type {Aircraft, AdsbBatch} from "../adsb/model";
import type {AisBatch, Vessel} from "../ais/model";

export const plane: Aircraft = {
  id: "flight",
  address: "1234AA",
  icao: true,
  addressType: 0,
  source: 0,
  firstSeen: 0,
  lastSeen: 2,
  messages: 2,
  corrected: 0,
  signal: -15,
  fields: {callsign: {at: 2, value: "DEMO"}},
  position: {lat: 45, lon: -93, at: 2, method: "global", surface: false},
  trail: [],
  recent: [],
  positionRejected: 0
};
export const airborne: AdsbBatch = {
  seconds: 2,
  aircraft: [plane],
  source: "replay",
  referenceTime: "2026-01-01T00:00:00Z",
  stats: {
    active: 1,
    positioned: 1,
    evicted: 0,
    samples: 1,
    rate: 2400000,
    valid: 2,
    corrected: 0,
    preambles: 2,
    rejected: 0,
    unknownAddress: 0,
    dropped: 0,
    discontinuities: 0,
    noise: 0,
    processingMs: 1,
    positionRejected: 0
  }
};
export const ship: Vessel = {
  mmsi: "123456789",
  kind: "ship",
  firstSeen: 0,
  lastSeen: 8,
  messages: 3,
  channel: "A",
  signalDbfs: -35,
  fields: {name: {at: 5, value: "MOON", type: 5}},
  position: {lat: 47, lon: -91, at: 8},
  trail: [],
  recent: []
};
export const maritime: AisBatch = {
  seconds: 8,
  source: "replay",
  input: {sampleRate: 2400000},
  stats: {
    active: 1,
    channels: [],
    positioned: 1,
    byType: {5: 1},
    processingMs: 1,
    unique: 1,
    evicted: 0,
    malformed: 0,
    samples: 200,
    discontinuities: 3,
    dropped: 1,
    decimation: 10
  },
  messages: [],
  vessels: [ship]
};
