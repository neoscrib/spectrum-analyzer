import {validNxdn, type NxdnOptions} from "./nxdn/model";
import {parseRecord} from "./json";
import {isAcceleration, type Acceleration} from "./gpu/runtime";
import {GOES_HZ} from "./goes/model";
import {dmrDefaults, validateDmr, type DmrOptions} from "./dmr/model";
export const SAMPLE_RATE = 2_400_000;
import {
  aisDefaults,
  validateAis,
  AIS_CENTER,
  AIS_CHANNELS,
  type AisOptions
} from "./ais/model";
import {
  gpsDefaults,
  l2Defaults,
  validateGps,
  gpsFrequency,
  type GpsOptions
} from "./gps/model";
import {adsbDefaults, validateAdsb, type AdsbOptions} from "./adsb/model";
import {defaultLiveDoppler} from "./meteor/live-doppler";
import {sameDefaults, type SameOptions} from "./same/model";
export const AUDIO_RATE = 48_000;
export const FFT_SIZE = 8192;
import {decoders, type DecoderId} from "./decoders";
import {validateTone, type ToneFilter} from "./presets/tones";
export {decoders, type DecoderId} from "./decoders";
import {ookDefaults, validateOok, type OokOptions} from "./ook/model";
import {
  rtl433Defaults,
  validateRtl433,
  type Rtl433Options
} from "./rtl433/model";
import {
  meteorDefaults,
  validateMeteor,
  type MeteorOptions
} from "./meteor/model";

export interface Settings {
  acceleration: Acceleration;
  nxdn?: NxdnOptions;
  dmr: DmrOptions;
  /** Transient receiver inputs for one DMR discovery dwell. */
  dmrScan?: number[];
  ais: AisOptions;
  gps: GpsOptions;
  gpsAlternate?: GpsOptions;
  sampleRate: number;
  adsb: AdsbOptions;
  same: SameOptions;
  meteor: MeteorOptions;
  p25AutoCenter: boolean;
  rtl433: Rtl433Options;
  ook: OokOptions;
  center: number;
  span: number;
  channel: number;
  bandwidth: number;
  decoder: DecoderId;
  deemphasis: number;
  stereo: boolean;
  rds: boolean;
  gain: number | null;
  ppm: number;
  squelch: number | null;
  nfmDeviation: number;
  tone: ToneFilter | null;
}
export const defaults: Settings = {
  acceleration: "auto",
  dmr: dmrDefaults,
  ais: aisDefaults,
  gps: gpsDefaults,
  sampleRate: SAMPLE_RATE,
  adsb: adsbDefaults,
  same: sameDefaults,
  meteor: meteorDefaults,
  p25AutoCenter: true,
  rtl433: rtl433Defaults,
  ook: ookDefaults,
  center: 100_000_000,
  span: SAMPLE_RATE,
  channel: 100_100_000,
  bandwidth: 200_000,
  decoder: "wfm",
  deemphasis: 75,
  stereo: true,
  rds: true,
  gain: 25.4,
  ppm: 0,
  squelch: -65,
  nfmDeviation: 2500,
  tone: null
};
export const validateSettings = (s: Settings): void => {
  if (!isAcceleration(s.acceleration)) {
    throw Error("Invalid DSP acceleration mode.");
  }
  if (s.nxdn !== undefined && !validNxdn(s.nxdn)) {
    throw Error("Invalid NXDN channel plan or radio access number.");
  }
  validateDmr(s.dmr);
  validateAis(s.ais);
  validateGps(s.gps);
  const rate = s.sampleRate ?? SAMPLE_RATE;
  if (!Number.isFinite(rate) || rate < 48000 || rate > 20000000) {
    throw Error("Capture rate must be between 48 kSPS and 20 MSPS.");
  }
  validateAdsb(s.adsb);
  if (
    !s.same ||
    typeof s.same.enabled !== "boolean" ||
    typeof s.same.attention !== "boolean"
  ) {
    throw Error("Choose whether to decode SAME and attention tones.");
  }
  if (typeof s.p25AutoCenter !== "boolean") {
    throw Error(
      "Choose whether P25 Trunking should auto-center active talkgroups."
    );
  }
  validateMeteor(s.meteor);
  validateRtl433(s.rtl433);
  validateOok(s.ook);
  if (!Number.isFinite(s.center) || s.center <= 0 || s.center > 100e9) {
    throw Error(
      "Center frequency must be positive and no greater than 100 GHz. Receiver tuning limits are checked when connecting."
    );
  }
  if (!Number.isFinite(s.span) || s.span < 25_000 || s.span > rate) {
    throw Error(
      `Displayed bandwidth must be between 25 kHz and ${rate / 1e6} MHz.`
    );
  }
  if (
    s.decoder === "ais" &&
    rate < (s.ais.channels === "both" ? 96000 : 48000)
  ) {
    throw Error(
      "Dual-channel AIS needs at least 96 kSPS; a single AIS channel needs 48 kSPS."
    );
  }
  const manifest = decoders.find((d) => d.id === s.decoder);
  if (!manifest) {
    throw Error("Unknown decoder.");
  }
  if (
    !Number.isFinite(s.bandwidth) ||
    s.bandwidth <= 0 ||
    (s.decoder !== "none" && s.bandwidth > rate)
  ) {
    throw Error("Invalid decoder channel bandwidth.");
  }
  if (s.decoder === "adsb" && s.channel !== 1090000000) {
    throw Error(
      "1090ES decodes at 1090 MHz. Adjust the capture center or RF gain instead."
    );
  }
  if (
    s.decoder === "goes" &&
    (s.channel !== GOES_HZ || rate < 1500000 || rate > 6000000)
  ) {
    throw Error("GOES HRIT requires 1694.1 MHz and 1.5–6 MSPS IQ.");
  }
  if (s.decoder === "gps" && s.channel !== gpsFrequency(s.gps)) {
    throw Error(
      `GPS decodes at ${(gpsFrequency(s.gps) / 1e6).toFixed(3)} MHz. Adjust the capture center instead.`
    );
  }
  if (s.decoder === "ais") {
    const channel =
      s.ais.channels === "both" ? AIS_CENTER : AIS_CHANNELS[s.ais.channels];
    if (
      s.channel !== channel ||
      s.bandwidth !== (s.ais.channels === "both" ? 75000 : 25000)
    ) {
      throw Error(
        "AIS channel tuning follows the selected AIS 1 / AIS 2 channel plan."
      );
    }
    if (s.sampleRate < (s.ais.channels === "both" ? 96000 : 48000)) {
      throw Error(
        "Dual-channel AIS needs at least 96 kSPS; a single AIS channel needs 48 kSPS."
      );
    }
  }
  if (s.decoder !== "none" && !manifest.bandwidths.includes(s.bandwidth)) {
    throw Error(
      `Choose a supported ${s.decoder.toUpperCase()} channel bandwidth.`
    );
  }
  if (
    !Number.isFinite(s.channel) ||
    (s.decoder !== "none" &&
      Math.abs(s.channel - s.center) +
        (s.decoder === "p25" ? 24000 : s.bandwidth / 2) >
        rate / 2)
  ) {
    throw Error(
      `Keep the whole decoder channel inside the ${rate / 1e6} MHz captured band.`
    );
  }
  if (
    s.gain !== null &&
    (!Number.isFinite(s.gain) || s.gain < -100 || s.gain > 150)
  ) {
    throw Error(
      "Enter a valid gain from −100 to 150 dB. Receiver gain limits are checked when connecting."
    );
  }
  if (!Number.isFinite(s.ppm) || Math.abs(s.ppm) > 200) {
    throw Error("Frequency correction must be between −200 and +200 ppm.");
  }
  if (![0, 50, 75].includes(s.deemphasis)) {
    throw Error("Choose 50 µs, 75 µs, or no de-emphasis.");
  }
  if (typeof s.stereo !== "boolean") {
    throw Error("Choose Auto stereo or Mono audio.");
  }
  if (typeof s.rds !== "boolean") {
    throw Error("Choose whether to decode RDS/RBDS.");
  }
  if (
    s.squelch !== null &&
    (!Number.isFinite(s.squelch) || s.squelch < -100 || s.squelch > -20)
  ) {
    throw Error("Choose squelch Off or a threshold from −100 to −20 dBFS.");
  }
  if (![2500, 5000, 7500].includes(s.nfmDeviation)) {
    throw Error("Choose a supported FM deviation.");
  }
  validateTone(s.tone);
  if (!decoders.some((d) => d.id === s.decoder)) {
    throw Error("Unknown decoder.");
  }
};
export const moveCenter = (s: Settings, center: number): Settings => {
  // A trunking control channel is an absolute frequency. Repositioning its RF
  // capture must not silently move that known control channel to another MHz.
  return {
    ...s,
    center,
    channel:
      s.decoder === "p25" ||
      s.decoder === "adsb" ||
      s.decoder === "gps" ||
      s.decoder === "goes" ||
      s.decoder === "ais"
        ? s.channel
        : center + (s.channel - s.center)
  };
};
export const clampChannel = (s: Settings, channel: number): number => {
  const edge = (s.sampleRate ?? SAMPLE_RATE) / 2 - s.bandwidth / 2;
  return (
    Math.round(
      Math.max(s.center - edge, Math.min(s.center + edge, channel)) / 1000
    ) * 1000
  );
};
export const frequencyAt = (
  x: number,
  width: number,
  center: number,
  span: number
): number => {
  return center + (Math.max(0, Math.min(1, x / width)) - 0.5) * span;
};
export const binRange = (
  x: number,
  pixels: number,
  size: number,
  span: number,
  sampleRate = SAMPLE_RATE
): [number, number] => {
  const start = ((1 - span / sampleRate) / 2) * size;
  const binsPerPixel = ((span / sampleRate) * size) / pixels;
  const lo = Math.max(
    0,
    Math.min(size - 1, Math.floor(start + x * binsPerPixel))
  );
  return [
    lo,
    Math.max(lo + 1, Math.min(size, Math.ceil(start + (x + 1) * binsPerPixel)))
  ];
};
export const readSettings = (): Settings => {
  try {
    const stored = parseRecord(
      localStorage.getItem("spectrum-settings") || "{}"
    );
    // Migrate the old keys before merging with the current Settings shape.
    if (stored.decoder === "armer") {
      stored.decoder = "p25";
    }
    if (typeof stored.armerAutoCenter === "boolean") {
      stored.p25AutoCenter = stored.armerAutoCenter;
    }
    delete stored.armerAutoCenter;
    const saved = {...defaults, ...stored};
    if (!isAcceleration(saved.acceleration)) {
      saved.acceleration = "auto";
    }
    // Enable the new default once for existing app preferences, then retain
    // subsequent explicit opt-outs. Capture/recovery metadata is not migrated.
    const meteor = {...meteorDefaults, ...saved.meteor};
    if (saved.meteor?.autoBiasDefaultVersion !== 1) {
      meteor.autoBias = true;
      meteor.autoBiasDefaultVersion = 1;
    }
    meteor.dopplerPreference =
      saved.meteor?.dopplerPreference ??
      (saved.meteor?.doppler ? "on" : "auto");
    saved.meteor = defaultLiveDoppler(meteor);
    saved.same = {...sameDefaults, ...saved.same};
    saved.adsb = {...adsbDefaults, ...saved.adsb};
    saved.gps = {
      ...(saved.gps?.signal === "l2c" ? l2Defaults : gpsDefaults),
      ...saved.gps
    };
    if (saved.gpsAlternate) {
      try {
        validateGps(saved.gpsAlternate);
      } catch {
        delete saved.gpsAlternate;
      }
    }
    if (!validNxdn(saved.nxdn)) {
      delete saved.nxdn;
    }
    delete saved.dmrScan;
    saved.dmr = {...dmrDefaults, ...saved.dmr};
    saved.ais = {...aisDefaults, ...saved.ais};
    validateSettings(saved);
    return saved;
  } catch {
    return {...defaults};
  }
};

// The second profile only contains search preferences, never a solution or orbit.
export const applyGpsOptions = (s: Settings, gps: GpsOptions): Settings => {
  if (gps.signal === s.gps.signal) {
    return {...s, gps};
  }
  const channel = gpsFrequency(gps);
  return {...s, gps, gpsAlternate: s.gps, channel, center: channel};
};
