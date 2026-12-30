import {
  type IqReplayRequest,
  inspectIqReplay,
  replayLimits
} from "../recording/replay";
import type {MeteorReplayRequest} from "../components/MeteorPanel";
import type {Settings} from "../model";
import type {Asset} from "./db";
import {assetFile} from "./storage";
import {
  metadataName,
  recordingFormat,
  recordingRate,
  type CaptureInfo
} from "../recording/model";

export type LibraryReplay =
  | (IqReplayRequest & {metadata: File; options?: never})
  | (MeteorReplayRequest & {metadata: File});

export const supportsReplay = (info: CaptureInfo): boolean => {
  const id = info.settings.decoder;
  if (id === "meteor") {
    return true;
  }
  if (
    !["am", "nfm", "wfm", "gps", "ais", "goes", "adsb", "nxdn", "dmr"].includes(
      id
    )
  ) {
    return false;
  }
  const limits = replayLimits(id);
  const rate = recordingRate(info);
  return (
    limits.formats.includes(recordingFormat(info)) &&
    rate >= limits.minRate &&
    rate <= limits.maxRate
  );
};

// Restore just this channel and decoder. Keep the operator's current hardware,
// acceleration preferences and all unrelated decoder configurations.
export const prepareReplay = async (
  item: Asset,
  current: Settings,
  spectrum: boolean
): Promise<LibraryReplay> => {
  if (!item.recording) {
    throw Error("Choose an IQ recording.");
  }
  const {info, metadata} = item.recording;
  const s = info.settings;
  const file = await assetFile(item);
  const meta = new File([metadata], metadataName(item.name), {
    type: "application/json"
  });
  const decoder = spectrum ? "none" : s.decoder;
  const settings: Settings = {
    ...current,
    decoder,
    center: s.center,
    channel: s.channel,
    bandwidth: s.bandwidth,
    sampleRate: s.sampleRate,
    span: s.span
  };
  switch (decoder) {
    case "wfm":
      Object.assign(settings, {
        deemphasis: s.deemphasis,
        rds: s.rds,
        stereo: s.stereo
      });
      break;
    case "nfm":
      Object.assign(settings, {
        squelch: s.squelch,
        tone: s.tone,
        nfmDeviation: s.nfmDeviation
      });
      break;
    case "gps":
      settings.gps = s.gps;
      break;
    case "ais":
      settings.ais = s.ais;
      break;
    case "nxdn":
      if (s.nxdn) {
        settings.nxdn = s.nxdn;
      } else {
        delete settings.nxdn;
      }
      break;
    case "dmr":
      settings.dmr = s.dmr;
      break;
    case "adsb":
      settings.adsb = s.adsb;
      break;
    case "meteor": {
      const {importMeteorProfile} = await import("../meteor/profile");
      const {
        settings: profile,
        options,
        format,
        sampleRate
      } = importMeteorProfile(JSON.parse(metadata), settings);
      return {
        file,
        metadata: meta,
        settings: profile,
        options,
        source: {
          format,
          sampleRate,
          offset: 0,
          length: file.size,
          center: profile.center,
          referenceTime: info.startedAt
        }
      };
    }
  }
  const request = await inspectIqReplay(file, meta, settings);
  return {...request, metadata: meta};
};
