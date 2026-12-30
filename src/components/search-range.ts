import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";

export const mhz = (hz: number): string =>
  (hz / 1e6).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
export const editable = (
  s: Settings,
  r: ReceiverInfo
): {low: string; high: string} => ({
  low: mhz(Math.max(r.minHz, s.center - s.span / 2)),
  high: mhz(Math.min(r.maxHz, s.center + s.span / 2))
});
