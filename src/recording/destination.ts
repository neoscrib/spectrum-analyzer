import {
  type RecordingSink,
  captureName,
  type RecordingKind,
  type RecordingRequest
} from "./model";
import {librarySink} from "../library/storage";
import {iqStride} from "../meteor/input";
import type {IqFormat} from "../meteor/model";
import type {Settings} from "../model";
import {folderPath} from "../notes/folders";

import {opusAvailable, OPUS_BYTES} from "./opus";
import {PCM_BYTES} from "./wav";
import {downloadSink, folderSink} from "./storage";

export const byteRate = (
  kind: RecordingKind,
  rate: number,
  format: IqFormat
): number => {
  if (kind === "wav") {
    return PCM_BYTES;
  }
  if (kind === "opus") {
    return OPUS_BYTES;
  }
  return rate * iqStride(format);
};
export const noteFolder = (input: string): string => {
  return input.trim() ? folderPath(input.trim()) : "";
};
export const destination = async (
  request: RecordingRequest,
  current: Settings,
  generated: boolean,
  format: IqFormat
): Promise<RecordingSink> => {
  const {kind, seconds, mode, folder, title} = request;
  const source = generated ? "test" : "live";
  const name =
    kind === "iq"
      ? captureName(current, source, new Date(), format)
      : [
          "spectrum",
          generated ? "GENERATED" : null,
          current.decoder.toUpperCase(),
          (current.channel / 1e6).toFixed(6) + "M",
          new Date().toISOString().replace(/[:.]/g, "-"),
          crypto.randomUUID().slice(0, 8)
        ]
          .filter(Boolean)
          .join("-") +
        "." +
        kind;
  // Picker must be opened in the original button gesture.
  if (mode === "disk") {
    return folderSink(name);
  }
  if (kind === "opus" && !(await opusAvailable())) {
    throw Error("This browser cannot encode Opus. Choose WAV.");
  }
  if (mode === "download") {
    return downloadSink(name);
  }
  const expected = seconds
    ? seconds * byteRate(kind, current.sampleRate, format) +
      (kind === "iq" ? 0 : 1024)
    : 0;
  return librarySink(name, expected, {
    folder: folder === undefined ? undefined : noteFolder(folder),
    title
  });
};
