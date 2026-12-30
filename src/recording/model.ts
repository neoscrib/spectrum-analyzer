import {defaultNxdn} from "../nxdn/model";
import {dmrMetadata} from "../dmr/monitor";
import {SAMPLE_RATE, type Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import type {IqFormat} from "../meteor/model";
import {iqStride} from "../meteor/input";
import {PCM_RATE, PCM_STRIDE} from "./wav";

export type RecordingKind = "wav" | "opus" | "iq";
const sigmfType = (format: IqFormat) => {
  switch (format) {
    case "cu8":
      return "cu8";
    case "cs16":
      return "ci16_le";
    case "cf32":
      return "cf32_le";
  }
};
export interface RecordingRequest {
  mode: RecordingSink["mode"];
  kind: RecordingKind;
  seconds: number;
  folder?: string | undefined;
  title?: string;
}
export const BYTE_RATE = SAMPLE_RATE * 2;
export const MEMORY_LIMIT = 64 * 1024 * 1024;
export const QUEUE_LIMIT = 16 * 1024 * 1024;
export const recordingRate = (info: CaptureInfo): number =>
  info.audio
    ? PCM_RATE
    : (info.receiver?.sampleRate ?? info.settings.sampleRate ?? SAMPLE_RATE);
export const recordingFormat = (info: CaptureInfo): IqFormat =>
  info.receiver?.format ?? "cu8";
export const recordingStride = (info: CaptureInfo): 2 | 4 | 8 =>
  info.audio ? PCM_STRIDE : iqStride(recordingFormat(info));
export interface CaptureInfo {
  audio?: boolean;
  opus?: boolean;
  filename: string;
  source: "live" | "test";
  settings: Settings;
  startedAt: string;
  receiver?: ReceiverInfo | undefined;
}
export interface RecordingState {
  phase: "idle" | "recording" | "saving" | "complete" | "error";
  mode?: RecordingSink["mode"];
  info?: CaptureInfo | undefined;
  bytes: number;
  written: number;
  queued: number;
  reason: string;
  dataSaved: boolean;
  metadataSaved: boolean;
  metadata?: string | undefined;
  blob?: Blob | undefined;
}
export const idleRecording: RecordingState = {
  phase: "idle",
  bytes: 0,
  written: 0,
  queued: 0,
  reason: "",
  dataSaved: false,
  metadataSaved: false
};
export const captureName = (
  settings: Settings,
  source: "live" | "test",
  date = new Date(),
  format: IqFormat = "cu8"
): string => {
  return `spectrum-${source === "test" ? "GENERATED-" : ""}${(settings.center / 1e6).toFixed(6)}M-${(settings.sampleRate ?? SAMPLE_RATE) / 1000}k-${date.toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}.${format}`;
};
export const metadataName = (filename: string): string => {
  return filename.replace(/\.(cu8|cs16|cf32)$/i, "") + ".sigmf-meta";
};
/** Core-only SigMF 1.2.6, referencing the raw non-conforming dataset by
 * name. Time is host receipt time, not a calibrated hardware timestamp. */
export const captureMetadata = (
  info: CaptureInfo,
  bytes: number,
  reason: string
): string => {
  const s = info.settings;
  const format = recordingFormat(info);
  const samples = bytes / recordingStride(info);
  const sourceLabel = () => {
    if (info.source === "test" || info.receiver?.generated) {
      return `GENERATED ${s.decoder.toUpperCase()} IQ; not received RF.`;
    }
    if (info.receiver) {
      return `Live ${info.receiver.name} ${info.receiver.transport} IQ; native ${info.receiver.nativeFormat} at ${info.receiver.nativeRate} samples/s.`;
    }
    return "Live RTL-SDR WebUSB IQ.";
  };
  const quantizationLabel = () => {
    if (format === "cu8") {
      return " and 8-bit quantization";
    }
    if (format === "cs16") {
      return " and signed 16-bit quantization";
    }
    return "; float32 precision retained without integer quantization";
  };
  const encodingLabel = () => {
    if (format === "cu8") {
      return "unsigned 8-bit, zero near 127.5";
    }
    if (format === "cs16") {
      return "signed 16-bit little-endian";
    }
    return "float32 little-endian";
  };
  return (
    JSON.stringify(
      {
        global: {
          "core:datatype": sigmfType(format),
          ...(s.decoder === "meteor" ||
          s.decoder === "dmr" ||
          s.decoder === "nxdn" ||
          info.receiver
            ? {
                "core:extensions": [
                  {name: "spectrum", version: "1.0.0", optional: true}
                ],
                ...(s.decoder === "meteor"
                  ? {"spectrum:meteor": {...s.meteor, frequency: s.channel}}
                  : {}),
                ...(info.receiver ? {"spectrum:receiver": info.receiver} : {}),
                ...(s.decoder === "gps" ? {"spectrum:gps": s.gps} : {}),
                ...(s.decoder === "nxdn"
                  ? {
                      "spectrum:nxdn": {
                        ...(s.nxdn ?? defaultNxdn),
                        channelHz: Math.round(s.channel)
                      }
                    }
                  : {}),
                ...(s.decoder === "dmr"
                  ? {"spectrum:dmr": dmrMetadata(s)}
                  : {}),
                ...(s.decoder === "ais" ? {"spectrum:ais": s.ais} : {})
              }
            : {}),
          "core:sample_rate": recordingRate(info),
          "core:version": "1.2.6",
          "core:dataset": info.filename,
          "core:recorder": "Spectrum browser SDR",
          "core:description": [
            sourceLabel(),
            `${info.receiver?.transport === "WebSocket" ? "Bridge output after streaming sample-rate conversion when needed" + quantizationLabel() : "Full capture before decoder channel filtering"}; I then Q, ${encodingLabel()}. ${bytes} bytes; ${samples} complex samples; ${(samples / recordingRate(info)).toFixed(6)} seconds.`,
            `Requested tuner gain: ${s.gain === null ? "auto" : s.gain + " " + (info.receiver?.gain.unit ?? "dB")}; PPM correction: ${s.ppm}. ${info.receiver?.transport === "WebSocket" ? "Antenna power follows the native driver's settings; not controlled by the bridge." : "Bias tee off."}`,
            `Selected decoder: ${s.decoder}; channel: ${s.channel} Hz; decoder bandwidth: ${s.bandwidth} Hz (not applied to recorded IQ).`,
            `Capture ended: ${reason}. Timestamp is approximate host receipt time of the first recorded block, not a hardware clock. Sample continuity is not hardware timestamp-verified.`
          ].join(" "),
          ...(info.source === "live"
            ? {
                "core:hw": info.receiver
                  ? `${info.receiver.name} (${info.receiver.transport})`
                  : "RTL-SDR (WebUSB)"
              }
            : {})
        },
        captures: samples
          ? [
              {
                "core:sample_start": 0,
                "core:frequency": s.center,
                "core:datetime": info.startedAt
              }
            ]
          : [],
        annotations: samples
          ? [
              {
                "core:sample_start": 0,
                "core:sample_count": samples,
                "core:label":
                  info.source === "test" || info.receiver?.generated
                    ? "GENERATED test IQ"
                    : "Live RF capture"
              }
            ]
          : []
      },
      null,
      2
    ) + "\n"
  );
};
export interface RecordingSink {
  mode: "disk" | "download" | "library";
  capacity?: number;
  filename: string;
  write: (data: Uint8Array) => Promise<void>;
  close: (header?: Uint8Array<ArrayBuffer>) => Promise<Blob | undefined>;
  abort: () => Promise<void>;
  saveMetadata: (
    text: string,
    info: CaptureInfo,
    bytes: number,
    encodedBytes?: number
  ) => Promise<void | string>;
}
