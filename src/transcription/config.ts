import {parseRecord} from "../json";
import type {TranscriptionConfig} from "./types";
import {speechModels} from "./models";

export const transcriptionDefaults: TranscriptionConfig = {
  model: "base.en",
  threads: 2,
  vad: true,
  vadThreshold: 0.35,
  prompt: "",
  preRollMs: 500,
  postRollMs: 750,
  hangMs: 0,
  minMs: 300,
  maxMs: 30000,
  overlapMs: 1000,
  energyDbfs: -45,
  receivers: {},
  persist: false,
  retentionHours: 168,
  storageMb: 10
};
export const validateTranscription = (c: TranscriptionConfig): void => {
  const bounded = (n: number, min: number, max: number) =>
    Number.isFinite(n) && n >= min && n <= max;
  if (
    !speechModels.some((m) => m.id === c.model && m.id !== "silero-v6.2.0") ||
    !Number.isInteger(c.threads) ||
    !bounded(c.threads, 1, 8) ||
    typeof c.vad !== "boolean" ||
    !bounded(c.vadThreshold, 0.05, 0.95) ||
    typeof c.prompt !== "string" ||
    c.prompt.length > 2000 ||
    !bounded(c.preRollMs, 0, 2000) ||
    !bounded(c.postRollMs, 0, 3000) ||
    !bounded(c.hangMs, 0, 2000) ||
    !bounded(c.minMs, 100, 2000) ||
    !bounded(c.maxMs, 3000, 30000) ||
    !bounded(c.overlapMs, 0, 2000) ||
    c.overlapMs >= c.maxMs / 2 ||
    c.preRollMs >= c.maxMs / 2 ||
    !bounded(c.energyDbfs, -90, -5) ||
    typeof c.persist !== "boolean" ||
    !bounded(c.retentionHours, 1, 720) ||
    !bounded(c.storageMb, 1, 100) ||
    !c.receivers ||
    typeof c.receivers !== "object" ||
    Array.isArray(c.receivers) ||
    Object.keys(c.receivers).length > 200
  ) {
    throw Error(
      "Choose valid transcription, segmentation and retention settings."
    );
  }
  for (const r of Object.values(c.receivers)) {
    if (
      !r ||
      (r.enabled !== undefined && typeof r.enabled !== "boolean") ||
      (r.prompt !== undefined &&
        (typeof r.prompt !== "string" || r.prompt.length > 2000))
    ) {
      throw Error("Invalid receiver transcription preference.");
    }
  }
};
export const readTranscriptionConfig = (): TranscriptionConfig => {
  try {
    const c = {
      ...transcriptionDefaults,
      ...parseRecord(localStorage.getItem("spectrum-transcription-v1") || "{}")
    };
    validateTranscription(c);
    return c;
  } catch {
    return structuredClone(transcriptionDefaults);
  }
};
