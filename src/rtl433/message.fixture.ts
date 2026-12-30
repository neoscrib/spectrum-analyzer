import type {Rtl433Message} from "./model";

export const message: Rtl433Message = {
  id: 1,
  receivedAt: "2026-11-20T12:00:00Z",
  source: "test",
  frequency: 433920000,
  bandwidth: 200000,
  data: {model: "Nexus", id: 0},
  raw: {
    version: 1,
    protocol: 1,
    totalRows: 1,
    truncated: true,
    rows: [{index: 0, bits: 10, sourceBits: 16, hex: "12c0"}]
  }
};
