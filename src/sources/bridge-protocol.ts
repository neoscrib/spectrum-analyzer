import {isRecord as object, finite} from "../json";
import type {ReceiverInfo} from "./model";

const rate = (value: unknown): value is number =>
  finite(value) && value >= 48000 && value <= 20000000;

const gainRange = (gain: unknown): gain is ReceiverInfo["gain"] =>
  object(gain) &&
  finite(gain.min) &&
  finite(gain.max) &&
  gain.min <= gain.max &&
  finite(gain.step) &&
  gain.step > 0 &&
  typeof gain.auto === "boolean" &&
  (gain.unit === undefined || gain.unit === "index");

const frequencyRanges = (ranges: unknown): ranges is [number, number][] =>
  Array.isArray(ranges) &&
  ranges.length <= 32 &&
  ranges.every(
    (range: unknown) =>
      Array.isArray(range) &&
      range.length === 2 &&
      finite(range[0]) &&
      finite(range[1]) &&
      range[0] <= range[1]
  );

const receiver = (info: unknown): info is Omit<ReceiverInfo, "transport"> => {
  if (!object(info) || !rate(info.sampleRate) || !rate(info.nativeRate)) {
    return false;
  }
  return (
    typeof info.name === "string" &&
    info.name.length <= 160 &&
    (info.format === "cu8" ||
      info.format === "cs16" ||
      info.format === "cf32") &&
    (info.sampleRates === undefined ||
      (Array.isArray(info.sampleRates) &&
        info.sampleRates.length <= 100 &&
        info.sampleRates.every(rate))) &&
    (info.maxNativeRate === undefined || rate(info.maxNativeRate)) &&
    finite(info.minHz) &&
    finite(info.maxHz) &&
    info.minHz <= info.maxHz &&
    gainRange(info.gain) &&
    typeof info.nativeFormat === "string" &&
    info.nativeFormat.length <= 16 &&
    (info.frequencyRanges === undefined ||
      frequencyRanges(info.frequencyRanges)) &&
    typeof info.ppm === "boolean" &&
    (info.usableBandwidthHz === undefined ||
      (finite(info.usableBandwidthHz) &&
        info.usableBandwidthHz > 0 &&
        info.usableBandwidthHz <= info.nativeRate)) &&
    (info.canControl === undefined || typeof info.canControl === "boolean") &&
    (info.generated === undefined || typeof info.generated === "boolean") &&
    (info.center === undefined || finite(info.center))
  );
};

export const checkedInfo = (info: unknown): ReceiverInfo => {
  if (!receiver(info)) {
    throw Error("SDR bridge returned incompatible receiver capabilities.");
  }
  return {...info, transport: "WebSocket"};
};

export const configuration = (
  result: unknown
): {generation: number; info: ReceiverInfo} => {
  if (
    !object(result) ||
    !finite(result.generation) ||
    !Number.isInteger(result.generation) ||
    result.generation < 0 ||
    result.generation > 0xffffffff
  ) {
    throw Error("Invalid SDR bridge configuration generation.");
  }
  return {generation: result.generation, info: checkedInfo(result.info)};
};

type BridgeMessage =
  | {type: "info"; info: ReceiverInfo}
  | {type: "response"; id: number; result: unknown; error: string | undefined};

export const bridgeMessage = (data: string): BridgeMessage => {
  if (data.length > 32768) {
    throw Error("SDR bridge response is too large.");
  }
  const message: unknown = JSON.parse(data);
  if (!object(message)) {
    throw Error("Invalid SDR bridge response.");
  }
  if (message.error != null && typeof message.error !== "string") {
    throw Error("Invalid SDR bridge error response.");
  }
  const error = message.error?.slice(0, 500);
  if (message.type === "error") {
    throw Error(error || "SDR bridge failed.");
  }
  if (message.type === "info") {
    return {type: "info", info: checkedInfo(message.info)};
  }
  if (typeof message.id !== "number" || !Number.isSafeInteger(message.id)) {
    throw Error("Invalid SDR bridge command ID.");
  }
  return {
    type: "response",
    id: message.id,
    result: message.result,
    error
  };
};

export interface BridgeReceiver {
  label: string;
  args: string;
}

export const bridgeReceivers = (result: unknown): BridgeReceiver[] => {
  if (!Array.isArray(result) || result.length > 100) {
    throw Error("Invalid bridge device list.");
  }
  return result.map((r: unknown) => {
    if (
      !object(r) ||
      typeof r.label !== "string" ||
      typeof r.args !== "string"
    ) {
      throw Error("Invalid bridge device list.");
    }
    return {label: r.label, args: r.args};
  });
};
