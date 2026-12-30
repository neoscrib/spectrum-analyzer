import type {Settings} from "../model";
import {validateSourceDecoder, type ReceiverInfo} from "../sources/model";
import type {SystemInformation} from "./model";

export interface ControlProposal {
  center: number;
  channel: number;
}
/** Prefer a digital channel change within the current capture. Otherwise retain
 * its RF offset where possible, respecting the receiver's actual tuning ranges. */
export const controlProposal = (
  settings: Settings,
  channel: number,
  receiver: ReceiverInfo
): ControlProposal | null => {
  if (!Number.isInteger(channel) || channel <= 0) {
    return null;
  }
  const half =
    Math.min(
      receiver.nativeRate,
      receiver.sampleRate,
      receiver.usableBandwidthHz ?? Infinity
    ) /
      2 -
    32000;
  if (half <= 0) {
    return null;
  }
  const ranges: [number, number][] =
    receiver.canControl === false
      ? [[settings.center, settings.center]]
      : (receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]);
  const offset =
    Math.abs(settings.channel - settings.center) >= 40000
      ? settings.channel - settings.center
      : 675000;
  const centers = [settings.center];
  for (const [min, max] of ranges) {
    const lo = Math.max(min, channel - half);
    const hi = Math.min(max, channel + half);
    if (lo <= hi) {
      centers.push(Math.max(lo, Math.min(hi, channel - offset)));
    }
  }
  for (const center of centers) {
    if (Math.abs(channel - center) > half) {
      continue;
    }
    try {
      validateSourceDecoder({...settings, center, channel}, receiver);
      return {center, channel};
    } catch {
      /* Skip controls the currently connected receiver cannot capture. */
    }
  }
  return null;
};

export class P25ControlSearch {
  private current: number | undefined;
  private since = 0;
  private tried = new Set<number>();
  private learned: number[] = [];
  private site = "";
  reset(): void {
    this.current = undefined;
    this.since = 0;
    this.tried.clear();
    this.learned = [];
    this.site = "";
  }
  observe({
    now,
    enabled,
    active,
    paused,
    fresh,
    locked,
    settings,
    receiver,
    information,
    saved,
    allowed
  }: {
    now: number;
    enabled: boolean;
    active: boolean;
    paused: boolean;
    fresh: boolean;
    locked: boolean;
    settings: Settings;
    receiver: ReceiverInfo;
    information?: SystemInformation | undefined;
    saved: number[];
    allowed?: (hz: number) => boolean;
  }): ControlProposal | null {
    if (!enabled || !active) {
      this.reset();
      return null;
    }
    if (this.current !== settings.channel) {
      this.current = settings.channel;
      this.tried.add(settings.channel);
      this.since = now;
    }
    if (locked && fresh && information?.site) {
      const s = information.site;
      const identity = `${information.network?.wacn ?? 0}:${s.system}:${s.rfss}:${s.site}`;
      if (identity !== this.site) {
        this.learned = [];
        this.site = identity;
      }
      this.learned = [
        ...new Set(
          [
            ...this.learned,
            information.primary?.downlink,
            ...information.secondary.map((c) => c.downlink)
          ].filter((f): f is number => typeof f === "number" && f > 0)
        )
      ].slice(-32);
    }
    // A stalled worker/transport is not evidence of an idle control channel.
    // Start a fresh grace period after recording/configuration/disconnect pauses.
    if (paused || !fresh || locked) {
      this.since = now;
      if (locked && fresh) {
        this.tried.clear();
        this.tried.add(settings.channel);
      }
      return null;
    }
    if (now - this.since < 5000) {
      return null;
    }
    const candidates = [
      ...new Set([...this.learned, ...saved, settings.channel])
    ]
      .filter((f) => f !== settings.channel && (!allowed || allowed(f)))
      .slice(0, 64)
      .map((f) => controlProposal(settings, f, receiver))
      .filter((p): p is ControlProposal => p !== null);
    if (!candidates.length) {
      return null;
    }
    let candidate = candidates.find((c) => !this.tried.has(c.channel));
    if (!candidate) {
      this.tried.clear();
      this.tried.add(settings.channel);
      candidate = candidates[0]!;
    }
    this.tried.add(candidate.channel);
    this.since = now;
    return candidate;
  }
}
