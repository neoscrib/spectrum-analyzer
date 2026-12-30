import {nxdnReplay} from "../nxdn/model";
import {iqStride} from "../meteor/input";
import {gpsFrequency, GPS_BANDWIDTH} from "../gps/model";
import type {Settings} from "../model";
import {inspectIq, type IqSource} from "../meteor/iq";
import type {IqFormat} from "../meteor/model";

const sigmfFormats = new Map<string, IqFormat>([
  ["cu8", "cu8"],
  ["ci16_le", "cs16"],
  ["ci16", "cs16"],
  ["cf32_le", "cf32"]
]);

export interface IqReplayRequest {
  fast?: boolean;
  file: File;
  source: IqSource;
  settings: Settings;
}
export const replayLimits = (
  decoder: Settings["decoder"]
): {
  formats: IqFormat[];
  minRate: number;
  maxRate: number;
} => {
  const flexible = ["none", "gps", "ais", "goes"].includes(decoder);
  const minimumRate = () => {
    if (decoder === "goes") {
      return 1500000;
    }
    if (decoder === "gps") {
      return 2046000;
    }
    if (flexible) {
      return 48000;
    }
    return 2400000;
  };
  const maximumRate = () => {
    if (decoder === "goes") {
      return 6000000;
    }
    if (decoder === "gps") {
      return 8000000;
    }
    if (flexible) {
      return 20000000;
    }
    return 2400000;
  };
  return {
    formats: (flexible ? ["cu8", "cs16", "cf32"] : ["cu8"]) as IqFormat[],
    minRate: minimumRate(),
    maxRate: maximumRate()
  };
};
/** Shared bounded raw/SigMF import. Multi-capture
 * retunes must be implemented explicitly, never silently treated as one band. */
export const inspectIqReplay = async (
  file: File,
  metaFile: File | undefined,
  settings: Settings,
  referenceTime?: string,
  rawFormat: IqFormat = "cu8"
): Promise<IqReplayRequest> => {
  const limits = replayLimits(settings.decoder);
  const flexibleFormat = limits.formats.length > 1;
  if (!file.size || file.size % 2) {
    throw Error("Recordings must contain complete interleaved I/Q samples.");
  }
  let center = settings.center;
  let rate = settings.sampleRate ?? 2400000;
  let format: IqFormat = rawFormat;
  let dmrChannel: number | undefined;
  let metadata: Record<string, unknown> | undefined;
  let offset = 0;
  let length = file.size;
  if (settings.decoder === "goes" && /\.wav$/i.test(file.name)) {
    if (metaFile) {
      throw Error(
        "Select either a stereo IQ WAV or a SigMF recording with metadata."
      );
    }
    const wav = await inspectIq(
      file,
      {sampleRate: rate, replayFormat: format},
      limits.maxRate
    );
    if (!wav.offset || !wav.length) {
      throw Error("Choose a stereo IQ WAV with a valid data chunk.");
    }
    ({format, sampleRate: rate, offset, length} = wav);
  }
  if (metaFile) {
    if (metaFile.size > 1024 * 1024) {
      throw Error("SigMF metadata is too large.");
    }
    const meta: unknown = JSON.parse(await metaFile.text());
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
      throw Error("Invalid SigMF metadata.");
    }
    if ("captures" in meta && !Array.isArray(meta.captures)) {
      throw Error("SigMF captures must be an array.");
    }
    const global =
      "global" in meta && meta.global && typeof meta.global === "object"
        ? (meta.global as Record<string, unknown>)
        : {};
    const dmr = global["spectrum:dmr"];
    if (
      settings.decoder === "dmr" &&
      dmr &&
      typeof dmr === "object" &&
      "channelHz" in dmr
    ) {
      if (
        typeof dmr.channelHz !== "number" ||
        !Number.isInteger(dmr.channelHz)
      ) {
        throw Error("Invalid DMR channel frequency.");
      }
      dmrChannel = dmr.channelHz;
    }
    const datatype = global["core:datatype"];
    const declared =
      typeof datatype === "string" ? sigmfFormats.get(datatype) : undefined;
    if (
      !declared ||
      (!flexibleFormat && declared !== "cu8") ||
      typeof global["core:sample_rate"] !== "number" ||
      !Number.isFinite(global["core:sample_rate"]) ||
      global["core:sample_rate"] < 48000 ||
      global["core:sample_rate"] > 20000000
    ) {
      throw Error(
        flexibleFormat
          ? "This replay accepts CU8, CI16 little-endian and CF32 little-endian SigMF IQ."
          : "Choose CU8 recordings with a valid rate from 48 kSPS to 20 MSPS."
      );
    }
    format = declared;
    metadata = meta as Record<string, unknown>;
    rate = global["core:sample_rate"] as number;
    const captures =
      "captures" in meta && Array.isArray(meta.captures)
        ? (meta.captures as unknown[])
        : [];
    if (captures.length > 1) {
      throw Error("Replay supports one fixed-frequency SigMF capture.");
    }
    const c = captures[0];
    if (c !== undefined && (!c || typeof c !== "object" || Array.isArray(c))) {
      throw Error("Invalid SigMF capture entry.");
    }
    if (c && typeof c === "object") {
      const capture = c as Record<string, unknown>;
      if (
        capture["core:sample_start"] !== undefined &&
        capture["core:sample_start"] !== 0
      ) {
        throw Error("SigMF capture must start at sample zero.");
      }
      if (capture["core:frequency"] !== undefined) {
        if (
          typeof capture["core:frequency"] !== "number" ||
          !Number.isFinite(capture["core:frequency"])
        ) {
          throw Error("Invalid SigMF center frequency.");
        }
        center = capture["core:frequency"];
      }
      if (capture["core:datetime"] !== undefined) {
        if (typeof capture["core:datetime"] !== "string") {
          throw Error("Invalid SigMF capture datetime.");
        }
        const time = capture["core:datetime"];
        // Preserve fractional precision. Older SigMF files sometimes omit Z;
        // recording timestamps are UTC, never the browser's local timezone.
        referenceTime = /(?:z|[+-]\d{2}:\d{2})$/i.test(time)
          ? time
          : time + "Z";
        if (!Number.isFinite(Date.parse(referenceTime))) {
          throw Error("Invalid SigMF capture datetime.");
        }
      }
    }
  }
  if (settings.decoder === "gps" && (rate < 2046000 || rate > 8000000)) {
    throw Error("GPS replay requires 2.046–8 MSPS complex IQ.");
  }
  if (
    settings.decoder === "gps" &&
    Math.abs(center - gpsFrequency(settings.gps)) + GPS_BANDWIDTH / 2 > rate / 2
  ) {
    throw Error(
      "Recording does not cover the selected GPS signal. Check the band, center frequency and sample rate."
    );
  }
  if (
    settings.decoder !== "none" &&
    settings.decoder !== "gps" &&
    settings.decoder !== "ais" &&
    settings.decoder !== "goes" &&
    rate !== 2400000
  ) {
    throw Error(
      "This decoder requires CU8 recordings at 2.4 MSPS. Use spectrum-only replay for wideband IQ."
    );
  }
  if (
    !Number.isFinite(rate) ||
    rate < limits.minRate ||
    rate > limits.maxRate
  ) {
    throw Error(
      `Choose a replay sample rate from ${limits.minRate} to ${limits.maxRate} samples/second.`
    );
  }
  if (!limits.formats.includes(format)) {
    throw Error("This decoder's IQ replay requires CU8 at 2.4 MSPS.");
  }
  const stride = iqStride(format);
  if (length % stride) {
    throw Error("Recording ends with an incomplete complex IQ sample.");
  }
  return {
    file,
    source: {
      format,
      sampleRate: rate,
      offset,
      length,
      center,
      referenceTime,
      ...(metadata ? {metadata} : {})
    },
    settings: {
      ...settings,
      center,
      sampleRate: rate,
      span: settings.decoder === "none" ? rate : Math.min(settings.span, rate),
      ...(settings.decoder === "nxdn"
        ? nxdnReplay(settings, center, metadata)
        : {}),
      ...(settings.decoder === "dmr"
        ? {
            channel:
              dmrChannel ??
              (Math.abs(settings.channel - center) + 6250 <= rate / 2
                ? settings.channel
                : center)
          }
        : {}),
      ...(settings.decoder === "none" ? {channel: center} : {})
    }
  };
};
// Retain the existing import for external callers; new controls support all
// declared formats through inspectIqReplay rather than assuming unsigned bytes.
export const inspectCu8Replay = inspectIqReplay;
