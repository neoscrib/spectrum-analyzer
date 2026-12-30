import {AIS_CENTER, AIS_CHANNELS} from "../ais/model";
import {selectDecoder} from "../decoder-settings";
import {GPS_L1, GPS_L2, gpsDefaults, l2Defaults} from "../gps/model";
import {
  applyGpsOptions,
  decoders,
  validateSettings,
  type DecoderId,
  type Settings
} from "../model";
import {validateSourceDecoder, type ReceiverInfo} from "../sources/model";

export interface Tuning {
  hz: number;
  decoder?: DecoderId | undefined;
}

export const decoderLabel = (id: DecoderId): string => {
  switch (id) {
    case "none":
      return "Spectrum";
    case "adsb":
      return "ADS-B";
    case "rtl433":
      return "rtl_433";
    case "meteor":
      return "Meteor-M";
    default:
      return id.toUpperCase();
  }
};

export const frequencyText = (hz: number): string =>
  (hz / 1e6).toFixed(6).replace(/0{1,2}$/, "") + " MHz";

export const tuningText = (s: Settings): string => {
  return (
    frequencyText(s.decoder === "none" ? s.center : s.channel) +
    " (" +
    decoderLabel(s.decoder) +
    ")"
  );
};

const units: Record<string, number> = {hz: 1, khz: 1e3, mhz: 1e6, ghz: 1e9};
const ids = new Map(
  decoders.flatMap(
    ({id}) =>
      [
        [id, id],
        [decoderLabel(id).toLowerCase(), id]
      ] as const
  )
);
const pattern =
  /(?<![\p{L}\p{N}_.+−-])(?<!\d,)(\d{1,12}(?:|\.\d{1,9})[ \t]*(ghz|mhz|khz|hz))\b/giu;
const modeSuffix = /[ \t]*\(([\w-]+)\)|[ \t]+([\w-]+)\b/iy;
// Only match explicit units. Bare numbers are often IDs, dates or talkgroups.
export const tuningLinks = (
  text: string
): (Tuning & {start: number; end: number; label: string})[] => {
  const links: (Tuning & {start: number; end: number; label: string})[] = [];
  for (const m of text.matchAll(pattern)) {
    const label = m[1];
    const scale = m[2] && units[m[2].toLowerCase()];
    if (!label || !scale) {
      continue;
    }
    const value = parseFloat(label) * scale;
    const hz = Math.round(value);
    if (hz <= 0 || hz > 100e9 || Math.abs(hz - value) > 0.0001) {
      continue;
    }
    const end = m.index + m[0].length;
    modeSuffix.lastIndex = end;
    const suffix = modeSuffix.exec(text);
    const mode = suffix?.[1] ?? suffix?.[2];
    const decoder = mode ? ids.get(mode.toLowerCase()) : undefined;
    links.push({
      start: m.index,
      end: decoder ? modeSuffix.lastIndex : end,
      label,
      hz,
      decoder
    });
  }
  return links;
};

export function noteSettings(
  s: Settings,
  {hz, decoder = s.decoder}: Tuning,
  receiver: ReceiverInfo
): Settings {
  if (!Number.isSafeInteger(hz) || hz <= 0) {
    throw Error("Invalid frequency.");
  }
  // A shared server can pin its tuner to a single center but still allow
  // local demodulation anywhere inside the received IQ window.
  const ranges: [number, number][] =
    receiver.canControl === false
      ? [[0, Infinity]]
      : (receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]);
  const range = ranges.find(([lo, hi]) => hz >= lo && hz <= hi);
  if (!range) {
    throw Error(
      frequencyText(hz) + " is outside this receiver’s tuning range."
    );
  }

  let next = s;
  if (decoder === "gps") {
    if (hz !== GPS_L1 && hz !== GPS_L2) {
      throw Error(
        "GPS requires 1575.42 or 1227.6 MHz. Choose another decoder for this frequency."
      );
    }
    const base = hz === GPS_L2 ? l2Defaults : gpsDefaults;
    if (s.gps.signal !== base.signal) {
      next = applyGpsOptions(
        s,
        s.gpsAlternate?.signal === base.signal ? s.gpsAlternate : base
      );
    }
  }
  if (decoder === "ais") {
    let channels: "A" | "B" | "both";
    if (hz === AIS_CHANNELS.A) {
      channels = "A";
    } else if (hz === AIS_CHANNELS.B) {
      channels = "B";
    } else if (hz === AIS_CENTER) {
      channels = "both";
    } else {
      throw Error(
        "AIS requires 161.975, 162 or 162.025 MHz. Choose another decoder for this frequency."
      );
    }
    next = {...s, ais: {...s.ais, channels}};
  }
  const fixed = ["gps", "ais", "goes", "adsb"].includes(decoder);
  if (decoder !== s.decoder || fixed) {
    next = selectDecoder(next, decoder);
  }
  if (fixed) {
    if (next.channel !== hz) {
      throw Error(
        decoderLabel(decoder) +
          " requires " +
          frequencyText(next.channel) +
          ". Choose another decoder for this frequency."
      );
    }
  } else {
    // Keep in-view channels in the current capture. Otherwise place them a
    // little away from DC, within both the visible span and the native band.
    const width = Math.min(
      s.sampleRate,
      receiver.nativeRate,
      receiver.usableBandwidthHz ?? Infinity
    );
    const usable = width / 2 - (decoder === "p25" ? 24000 : next.bandwidth / 2);
    const half = Math.min(next.span / 2, usable);
    let center = s.center;
    if (decoder === "none") {
      center = hz;
    } else if (receiver.canControl === false) {
      if (Math.abs(hz - center) > usable) {
        throw Error("This frequency is outside the server’s shared capture.");
      }
      if (Math.abs(hz - center) > half) {
        next = {...next, span: next.sampleRate};
      }
    } else if (Math.abs(hz - center) > half) {
      const offset = Math.max(0, Math.floor(Math.min(100000, half / 2)));
      if (hz - offset >= range[0]) {
        center = hz - offset;
      } else if (hz + offset <= range[1]) {
        center = hz + offset;
      } else {
        center = hz;
      }
    }
    next = {...next, channel: hz, center};
  }
  if (receiver.canControl === false && next.center !== s.center) {
    throw Error("The server controls the receiver center frequency.");
  }
  validateSettings(next);
  validateSourceDecoder(next, receiver);
  return next;
}
