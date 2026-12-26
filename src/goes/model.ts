export const GOES_HZ = 1694100000;
export const GOES_BAND = 1205000;
export interface Product {
  name: string;
  vc: number;
  product: number;
  seconds: number;
}
export interface GoesFile extends Product {
  kind: "HRIT" | "EMWIN" | "DCS" | "Text" | "Graphic" | "ZIP" | "Data";
  data: Uint8Array;
}
export interface Strip extends Product {
  key: string;
  width: number;
  height: number;
  y: number;
  pixels: Uint8Array;
}
export interface StreamCounts {
  idle: number;
  missing: number;
  packets: number;
  crcErrors: number;
  discarded: number;
  lines: number;
  files: number;
  channels: Record<number, number>;
}
export interface GoesBatch extends StreamCounts {
  source: "live" | "test" | "replay";
  seconds: number;
  rate: number;
  locked: boolean;
  offset: number;
  quality: number;
  valid: number;
  rejected: number;
  corrected: number;
  viterbi: number;
  constellation: Float32Array;
  strips: Strip[];
  products: GoesFile[];
}
