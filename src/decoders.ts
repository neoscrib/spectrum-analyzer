import {GOES_BAND} from "./goes/model";
/** Discoverable decoder manifests. Only implemented modules appear in Decode as. */
import type {IqFormat} from "./meteor/model";

export type DecoderId =
  | "goes"
  | "dmr"
  | "nxdn"
  | "ais"
  | "gps"
  | "adsb"
  | "meteor"
  | "none"
  | "wfm"
  | "wwv"
  | "am"
  | "p25"
  | "nfm"
  | "ook"
  | "rtl433";
export interface DecoderManifest {
  id: DecoderId;
  name: string;
  description: string;
  requirements: {
    minSampleRate: number;
    bandwidthHz: number;
    inputSampleRate?: number;
    maxSampleRate?: number;
    inputFormats?: IqFormat[];
  };
  outputs: (
    "audio" | "telemetry" | "timecode" | "sync" | "message" | "image"
  )[];
  bandwidths: number[];
  supportsSame?: true;
  speechInput?: "pcm" | "tap";
}
export const decoders: DecoderManifest[] = [
  {
    id: "dmr",
    name: "DMR · voice & data",
    description: "Two-slot voice · Capacity Plus · packets and fleet locations",
    requirements: {
      minSampleRate: 12500,
      bandwidthHz: 12500,
      inputSampleRate: 2400000
    },
    outputs: ["audio", "telemetry", "message"],
    bandwidths: [12500]
  },
  {
    id: "nxdn",
    name: "NXDN48 · digital voice",
    description: "6.25 kHz · AMBE+2 · monitor up to eight channels",
    requirements: {
      minSampleRate: 6250,
      bandwidthHz: 6250,
      inputSampleRate: 2400000
    },
    outputs: ["audio", "telemetry"],
    speechInput: "tap",
    bandwidths: [6250]
  },
  {
    id: "ais",
    name: "AIS · maritime vessels",
    description:
      "AIS 1 / AIS 2 · GMSK · vessel positions, identity and voyage data",
    requirements: {
      minSampleRate: 48000,
      bandwidthHz: 25000,
      inputFormats: ["cu8", "cs16", "cf32"]
    },
    outputs: ["telemetry", "message"],
    bandwidths: [75000, 25000]
  },
  {
    id: "gps",
    name: "GPS · L1 C/A & L2C GNSS",
    description:
      "1575.420 or 1227.600 MHz · satellite tracking and standalone position",
    requirements: {
      minSampleRate: 2046000,
      maxSampleRate: 8000000,
      inputFormats: ["cu8", "cs16", "cf32"],
      bandwidthHz: 2046000
    },
    outputs: ["telemetry", "message"],
    bandwidths: [2046000]
  },
  {
    id: "adsb",
    name: "ADS-B · 1090 MHz aircraft",
    description:
      "1090ES / Mode S · aircraft positions, identification and telemetry",
    requirements: {
      minSampleRate: 2400000,
      bandwidthHz: 2000000,
      inputSampleRate: 2400000
    },
    outputs: ["telemetry", "message"],
    bandwidths: [2000000]
  },
  {
    id: "none",
    name: "None · spectrum only",
    description: "Inspect the spectrum without decoding audio.",
    requirements: {
      minSampleRate: 0,
      bandwidthHz: 0,
      inputFormats: ["cu8", "cs16", "cf32"]
    },
    outputs: [],
    bandwidths: []
  },
  {
    id: "wfm",
    supportsSame: true,
    speechInput: "pcm",
    name: "WFM · broadcast FM",
    description: "Wideband FM · auto stereo · RDS/RBDS · 48 kHz",
    requirements: {
      minSampleRate: 240000,
      bandwidthHz: 200000,
      inputSampleRate: 2400000
    },
    outputs: ["audio", "telemetry"],
    bandwidths: [150000, 180000, 200000, 220000]
  },
  {
    id: "am",
    supportsSame: true,
    speechInput: "pcm",
    name: "AM · amplitude modulation",
    description: "AM envelope audio · mono · 48 kHz",
    requirements: {
      minSampleRate: 48000,
      bandwidthHz: 10000,
      inputSampleRate: 2400000
    },
    outputs: ["audio"],
    bandwidths: [6000, 8000, 10000, 12000, 16000]
  },
  {
    id: "nfm",
    supportsSame: true,
    speechInput: "tap",
    name: "NFM · narrowband FM",
    description: "Analog FM voice · squelch · CTCSS / DCS",
    requirements: {
      minSampleRate: 24000,
      bandwidthHz: 12500,
      inputSampleRate: 2400000
    },
    outputs: ["audio", "telemetry", "message"],
    bandwidths: [10000, 12500, 15000, 20000, 25000]
  },
  {
    id: "ook",
    name: "OOK / ASK · pulse data",
    description: "Binary amplitude keying · pulse timings + configurable bits",
    requirements: {
      minSampleRate: 240000,
      bandwidthHz: 50000,
      inputSampleRate: 2400000
    },
    outputs: ["telemetry", "message"],
    bandwidths: [10000, 25000, 50000, 100000]
  },
  {
    id: "rtl433",
    name: "rtl_433 · ISM devices",
    description: "OOK + FSK device protocols · structured JSON messages",
    requirements: {
      minSampleRate: 240000,
      bandwidthHz: 200000,
      inputSampleRate: 2400000
    },
    outputs: ["message", "telemetry"],
    bandwidths: [50000, 100000, 150000, 200000]
  },
  {
    id: "goes",
    name: "GOES · HRIT / EMWIN",
    description: "1694.1 MHz · BPSK · weather imagery, bulletins and data",
    requirements: {
      minSampleRate: 1500000,
      maxSampleRate: 6000000,
      bandwidthHz: GOES_BAND,
      inputFormats: ["cu8", "cs16", "cf32"]
    },
    outputs: ["image", "message", "telemetry", "sync"],
    bandwidths: [GOES_BAND]
  },
  {
    id: "meteor",
    name: "Meteor-M · LRPT satellite",
    description: "QPSK / OQPSK · LRPT frames + six image channels",
    requirements: {
      minSampleRate: 180000,
      inputFormats: ["cu8", "cs16", "cf32"],
      maxSampleRate: 2400000,
      bandwidthHz: 180000
    },
    outputs: ["image", "telemetry"],
    bandwidths: [180000]
  },
  {
    id: "p25",
    speechInput: "tap",
    name: "P25 Trunking",
    description: "Phase I / II · IMBE / AMBE+2 audio + talkgroups",
    requirements: {
      minSampleRate: 2400000,
      bandwidthHz: 12500,
      inputSampleRate: 2400000
    },
    outputs: ["audio", "telemetry", "message"],
    bandwidths: [12500]
  },
  {
    id: "wwv",
    speechInput: "pcm",
    name: "WWV · NIST time code",
    description: "AM audio + 100 Hz digital UTC time code",
    requirements: {
      minSampleRate: 48000,
      bandwidthHz: 10000,
      inputSampleRate: 2400000
    },
    outputs: ["audio", "timecode", "sync"],
    bandwidths: [6000, 10000, 12000]
  }
];
export const receiverCapabilities = {
  sampleRate: 2400000,
  minHz: 24000000,
  maxHz: 1766000000
};
export function compatibility(
  manifest: DecoderManifest,
  receiver: typeof receiverCapabilities & {
    availableSampleRate?: number;
    format?: IqFormat;
  } = receiverCapabilities
): string | null {
  const available = receiver.availableSampleRate ?? receiver.sampleRate;
  if (
    !(manifest.requirements.inputFormats ?? ["cu8"]).includes(
      receiver.format ?? "cu8"
    )
  ) {
    return "This decoder requires CU8 IQ. Stop reception and choose CU8 bridge output to use it.";
  }
  if (
    manifest.requirements.maxSampleRate &&
    receiver.sampleRate > manifest.requirements.maxSampleRate
  ) {
    return `This decoder supports capture rates up to ${manifest.requirements.maxSampleRate / 1e6} MSPS.`;
  }
  if (manifest.requirements.minSampleRate > available) {
    return `Needs ${(manifest.requirements.minSampleRate / 1e6).toFixed(1)} MSPS; this receiver captures ${(available / 1e6).toFixed(3)} MSPS.`;
  }
  if (manifest.requirements.bandwidthHz > available) {
    return "Decoder bandwidth exceeds the captured band.";
  }
  if (
    manifest.requirements.inputSampleRate &&
    manifest.requirements.inputSampleRate !== receiver.sampleRate
  ) {
    return `This decoder pipeline currently requires ${manifest.requirements.inputSampleRate / 1e6} MSPS input.`;
  }
  return null;
}
export const wwvFrequencies = [
  2500000, 5000000, 10000000, 15000000, 20000000, 25000000
];
