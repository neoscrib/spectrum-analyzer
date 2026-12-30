import {parseRecord} from "../json";
import type {Settings} from "../model";
import type {IqFormat} from "../meteor/model";
import {compatibility, decoders} from "../decoders";

export type SourceKind = "rtl" | "hackrf" | "soapy" | "spyserver";
export const CAPTURE_RATES = [
  2400000, 4000000, 6000000, 8000000, 10000000, 12000000, 16000000, 20000000
];
export interface SourceOptions {
  kind: SourceKind;
  url: string;
  args: string;
  token?: string | undefined;
  spyBandwidth?: number;
  iqFormat?: IqFormat | undefined;
}
export interface ReceiverInfo {
  name: string;
  transport: "WebUSB" | "WebSocket";
  minHz: number;
  maxHz: number;
  frequencyRanges?: [number, number][];
  gain: {
    min: number;
    max: number;
    step: number;
    auto: boolean;
    unit?: "index";
  };
  usableBandwidthHz?: number;
  canControl?: boolean;
  center?: number;
  ppm: boolean;
  nativeRate: number;
  nativeFormat: string;
  sampleRate: number;
  format: IqFormat;
  generated?: boolean;
  sampleRates?: number[];
  maxNativeRate?: number;
}
export interface ReceiverSettings {
  center: number;
  gain: number | null;
  ppm: number;
  sampleRate?: number;
}
/** Sources deliver continuous, ordered IQ in their advertised format/rate.
 * Decoder compatibility is checked separately; wideband IQ is never silently narrowed. */
export interface RadioSource {
  info: ReceiverInfo;
  /** Network receivers can change tuning limits or control permissions live. */
  onInfo?: (info: ReceiverInfo) => void;
  configure(settings: ReceiverSettings): Promise<void>;
  readSamples(count: number): Promise<{data: ArrayBuffer}>;
  close(): Promise<void>;
}
export const defaultSource: SourceOptions = {
  kind: "rtl",
  url: "ws://127.0.0.1:8092",
  args: ""
};
export const readSourceOptions = (): SourceOptions => {
  try {
    const saved = parseRecord(localStorage.getItem("spectrum-source") ?? "{}");
    return {
      kind:
        saved.kind === "hackrf" ||
        saved.kind === "soapy" ||
        saved.kind === "spyserver"
          ? saved.kind
          : "rtl",
      url: typeof saved.url === "string" ? saved.url : defaultSource.url,
      args: typeof saved.args === "string" ? saved.args : "",
      iqFormat:
        saved.iqFormat === "cs16" || saved.iqFormat === "cf32"
          ? saved.iqFormat
          : "cu8",
      spyBandwidth:
        typeof saved.spyBandwidth === "number" &&
        [
          0, 125000, 250000, 500000, 1000000, 2000000, 4000000, 8000000,
          20000000
        ].includes(saved.spyBandwidth)
          ? saved.spyBandwidth
          : 0
    };
  } catch {
    return {...defaultSource};
  }
};
export const sourceDefaults = (
  kind: SourceKind,
  format: IqFormat = "cu8"
): ReceiverInfo => {
  const radioLabel = () => {
    if (kind === "rtl") {
      return "RTL-SDR";
    }
    if (kind === "hackrf") {
      return "HackRF One";
    }
    if (kind === "spyserver") {
      return "SpyServer";
    }
    return "SoapySDR receiver";
  };
  const minimumFrequency = () => {
    if (kind === "rtl") {
      return 24e6;
    }
    if (kind === "hackrf") {
      return 1e6;
    }
    return 1;
  };
  const gainLimits = (): ReceiverInfo["gain"] => {
    if (kind === "rtl") {
      return {min: 0, max: 49.6, step: 0.1, auto: true};
    }
    if (kind === "spyserver") {
      return {min: 0, max: 29, step: 1, auto: false, unit: "index"};
    }
    return {min: 0, max: 102, step: 2, auto: kind === "soapy"};
  };
  const sampleFormat = () => {
    if (kind === "hackrf") {
      return "cs8";
    }
    if (kind === "rtl") {
      return "cu8";
    }
    return "cf32";
  };
  return {
    name: radioLabel(),
    transport: ["soapy", "spyserver"].includes(kind) ? "WebSocket" : "WebUSB",
    minHz: minimumFrequency(),
    maxHz: kind === "rtl" ? 1766e6 : 6e9,
    gain: gainLimits(),
    ppm: !["hackrf", "spyserver"].includes(kind),
    nativeRate: 2400000,
    nativeFormat: sampleFormat(),
    sampleRate: 2400000,
    format: kind === "soapy" ? format : "cu8",
    sampleRates: ["rtl", "spyserver"].includes(kind)
      ? [2400000]
      : [...CAPTURE_RATES],
    maxNativeRate: kind === "rtl" ? 2400000 : 20000000
  };
};
export const validateReceiver = (
  s: ReceiverSettings,
  info: ReceiverInfo
): void => {
  if (
    s.sampleRate !== undefined &&
    !(info.sampleRates ?? [info.sampleRate]).includes(s.sampleRate)
  ) {
    throw Error(
      `${info.name} does not support a ${s.sampleRate / 1e6} MSPS capture. Choose an advertised capture rate.`
    );
  }
  if (s.sampleRate !== undefined && s.sampleRate !== info.sampleRate) {
    throw Error("Reconnect before changing the capture sample rate.");
  }
  const ranges = info.frequencyRanges ?? [[info.minHz, info.maxHz]];
  if (!ranges.some(([min, max]) => s.center >= min && s.center <= max)) {
    throw Error(`Frequency is outside ${info.name}'s tuning range.`);
  }
  if (
    s.gain === null
      ? !info.gain.auto
      : !Number.isFinite(s.gain) ||
        s.gain < info.gain.min ||
        s.gain > info.gain.max
  ) {
    throw Error(
      `Choose a supported gain for ${info.name} (${info.gain.min}–${info.gain.max} ${info.gain.unit ?? "dB"}${info.gain.auto ? " or auto" : ""}).`
    );
  }
  if (!info.ppm && s.ppm !== 0) {
    throw Error(`${info.name} does not offer PPM correction; set it to zero.`);
  }
};
export const validateSourceDecoder = (
  s: Settings,
  info: ReceiverInfo
): void => {
  validateReceiver(s, info);
  if (s.sampleRate !== info.sampleRate) {
    throw Error(
      "Receiver sample rate does not match the selected capture rate."
    );
  }
  // Resampling does not create capture bandwidth. Restrict the selected channel
  // to the native sampled band even when it is upsampled for a fixed-rate decoder.
  const available = Math.min(info.nativeRate, info.sampleRate);
  const usable = Math.min(available, info.usableBandwidthHz ?? available);
  if (
    s.decoder === "ais" &&
    available < (s.ais.channels === "both" ? 96000 : 48000)
  ) {
    throw Error(
      "AIS needs native capture of at least 96 kSPS for both channels, or 48 kSPS for one channel. Upsampling does not add RF bandwidth."
    );
  }
  const manifest = decoders.find((d) => d.id === s.decoder);
  const problem =
    manifest &&
    compatibility(manifest, {...info, availableSampleRate: available});
  if (problem) {
    throw Error(`${manifest!.name}: ${problem}`);
  }
  if (
    s.decoder !== "none" &&
    Math.abs(s.channel - s.center) + s.bandwidth / 2 > usable / 2
  ) {
    throw Error(
      `Keep the decoder channel inside ${info.name}'s ${(usable / 1e6).toFixed(3)} MHz usable capture.`
    );
  }
};
