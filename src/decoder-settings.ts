import {AIS_CENTER, AIS_CHANNELS} from "./ais/model";
import {GOES_HZ} from "./goes/model";
import {gpsFrequency} from "./gps/model";
import {decoders, SAMPLE_RATE, type DecoderId, type Settings} from "./model";
import {validControl} from "./p25/profiles";

// Shared by Decode as… and tuning links. Only reset the settings specific
// to decoder selection. The caller still applies the usual receiver checks.
export const selectDecoder = (
  s: Settings,
  decoder: DecoderId,
  lastControl?: number
): Settings => {
  const manifest = decoders.find((d) => d.id === decoder)!;
  const next = {
    ...s,
    decoder,
    bandwidth:
      decoder === "none" ? s.bandwidth : manifest.requirements.bandwidthHz
  };
  switch (decoder) {
    case "ais": {
      const mode = s.ais.channels;
      return {
        ...next,
        center: AIS_CENTER,
        channel: aisFrequency(mode),
        bandwidth: mode === "both" ? 75000 : 25000,
        span: Math.min(600000, s.sampleRate)
      };
    }
    case "gps":
      return {
        ...next,
        center: gpsFrequency(s.gps),
        channel: gpsFrequency(s.gps),
        span: s.sampleRate
      };
    case "adsb":
      return {
        ...next,
        center: 1090000000,
        channel: 1090000000,
        span: SAMPLE_RATE
      };
    case "meteor":
      return {...next, center: 137750000, channel: 137900000, span: 600000};
    case "wwv":
      return {...next, center: 25050000, channel: 25000000, span: 150000};
    case "p25":
      return {
        ...next,
        channel:
          lastControl ?? (validControl(s.channel) ? s.channel : s.center),
        span: SAMPLE_RATE
      };
    case "goes":
      return {...next, center: GOES_HZ, channel: GOES_HZ, span: s.sampleRate};
    default:
      return next;
  }
};

function aisFrequency(mode: "A" | "B" | "both") {
  if (mode === "both") {
    return AIS_CENTER;
  }
  return mode === "A" ? AIS_CHANNELS.A : AIS_CHANNELS.B;
}
