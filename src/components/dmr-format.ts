import type {Suggestion} from "../dmr/discovery";
import {
  receiveUTC,
  type DmrEvent,
  type DmrBatch,
  type Observation
} from "../dmr/model";

export const mhz = (v: number): string => (v / 1e6).toFixed(6);

export const fmt = (n: number | undefined, suffix: string): string =>
  n === undefined ? "—" : n.toFixed(1) + suffix;

export const time = (e: DmrEvent, b: DmrBatch): string =>
  receiveUTC(b.referenceTime, e.At)?.slice(11) ?? e.At.toFixed(3) + " s";

export const channel = (v: Observation): string =>
  mhz(v.frequency) +
  " · " +
  (v.slot ? "TS" + v.slot : "TS ?") +
  " · CC " +
  (v.color ?? "—");

export const accuracy = (v: Observation): string =>
  v.accuracy ??
  (v.radius !== undefined ? "Radius " + fmt(v.radius, " m") : "—");

export const channelMHz = (hz: number): string =>
  mhz(hz).replace(/0{1,2}$/, "");
export const suggestionKey = (r: Suggestion): string =>
  [r.hz, r.color, r.number].join("-");
