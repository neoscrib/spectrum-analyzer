import {observation, type DmrCall, type DmrEvent, type DmrBatch} from "./model";

export const freq = 438500000;

export const epoch = "2026-12-01T00:00:00.123456Z";

export const message: DmrEvent = {
  At: 2.125,
  Slot: 2,
  Color: 4,
  Burst: "Rate 1/2",
  State: "verified",
  Errors: 1,
  SyncDistance: 0,
  Header: {
    Format: "Confirmed",
    SAP: 4,
    Service: "IP",
    Source: 25,
    Destination: 42,
    Group: false,
    Blocks: 4
  },
  App: {
    Protocol: "LRRP",
    Confidence: "confirmed",
    Evidence: "document",
    Message: "Report",
    Position: {Lat: 44.2, Lon: -91.5, Heading: 0, Speed: 0}
  },
  Transport: {Kind: "IPv4", Integrity: "IPv4 checksum valid"},
  IP: "45000014000000004000a7a50c0000190c00002a"
};

export const o = observation(message, freq, epoch)!;

export const batch: DmrBatch = {
  referenceTime: epoch,
  frequency: freq,
  source: "replay",
  events: [message],
  observations: [o],
  processingMs: 40,
  bursts: 10,
  packets: 1,
  rejected: 0,
  protected: 0,
  privacy: 0,
  unsupported: 0,
  seconds: 3
};

export const voice: DmrCall = {
  ID: 1,
  Target: 42,
  Source: 25,
  Lane: 2,
  Group: true,
  Emergency: false,
  End: false,
  Alias: "Unit A",
  frequency: freq,
  start: 2,
  last: 4,
  slot: 2,
  color: 4,
  bursts: 6,
  concealed: 0
};
