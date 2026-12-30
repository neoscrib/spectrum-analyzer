export interface Rtl433Options {
  mode: "default" | "all" | "single";
  protocol: number;
  level: number | null;
}
export const rtl433Defaults: Rtl433Options = {
  mode: "default",
  protocol: 19,
  level: null
};
export const validateRtl433 = (o: Rtl433Options): void => {
  if (
    !o ||
    !["default", "all", "single"].includes(o.mode) ||
    !Number.isInteger(o.protocol) ||
    o.protocol < 1 ||
    o.protocol > 1000
  ) {
    throw Error("Choose a valid rtl_433 protocol selection.");
  }
  if (
    o.level !== null &&
    (!Number.isFinite(o.level) || o.level < -60 || o.level > -1)
  ) {
    throw Error("rtl_433 threshold must be Auto or −60 to −1 dBFS.");
  }
};
export interface Rtl433Protocol {
  id: number;
  name: string;
  disabled: number;
}
export interface Rtl433Status {
  enabled: number;
  ook: number;
  fsk: number;
  messages: number;
  truncated: number;
  dropped: number;
  protocols?: Rtl433Protocol[];
}
export interface Rtl433Message {
  id: number;
  receivedAt: string;
  source: "live" | "test";
  frequency: number;
  bandwidth: number;
  data: Record<string, unknown>;
  raw?: Rtl433Raw | undefined;
}
/** MSB-first demodulator input, captured before protocol transformations.
 * A decoder invocation can include several packets/repetitions, so these are
 * source rows, not an assertion that every byte belongs to this one message. */
export interface Rtl433Raw {
  version: 1;
  protocol: number;
  totalRows: number;
  truncated: boolean;
  rows: Rtl433RawRow[];
}
export interface Rtl433RawRow {
  index: number;
  bits: number;
  sourceBits: number;
  hex: string;
}
