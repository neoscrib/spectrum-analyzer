import type {DecoderId} from "../decoders";
import type {Asset, NoteTarget} from "./db";
import {assetMarkdown, fileSize} from "./links";
import {
  recordingRate,
  recordingStride,
  recordingFormat
} from "../recording/model";
import {SATELLITES} from "../meteor/settings";
import {tuningText, decoderLabel} from "../notes/tuning";
import type {MeteorStatus} from "../meteor/model";
import type {Settings} from "../model";

export interface RecordingNoteResult {
  title: string;
  body: string;
  decoder: DecoderId | undefined;
  attachments: string[];
  folder: string | undefined;
}

const satelliteName = (id: number) =>
  SATELLITES.find((s) => s.id === id)?.name ?? "Meteor-M";
export const assetTitle = (a: Asset): string => {
  const info = a.recording?.info ?? a.audio?.info;
  if (!info) {
    return a.name;
  }
  const s = info.settings;
  return (
    (s.decoder === "meteor"
      ? satelliteName(s.meteor.satellite)
      : decoderLabel(s.decoder)) +
    " · " +
    ((a.audio ? s.channel : s.center) / 1e6).toFixed(4) +
    " MHz"
  );
};
export const assetStats = (a: Asset): string => {
  if (a.audio) {
    return [
      a.audio.seconds.toFixed(2) + " s",
      a.audio.info.opus ? "Ogg Opus" : "WAV PCM",
      "48 kHz stereo",
      fileSize(a.size)
    ].join(" · ");
  }
  const info = a.recording?.info;
  if (!info) {
    return fileSize(a.size);
  }
  const rate = recordingRate(info);
  return [
    (a.size / rate / recordingStride(info)).toFixed(2) + " s",
    rate / 1e6 + " MSPS",
    recordingFormat(info).toUpperCase(),
    fileSize(a.size)
  ].join(" · ");
};
export const recordingNote = (item: Asset): RecordingNoteResult => {
  const info = item.recording?.info ?? item.audio?.info;
  const date = new Date(item.created).toISOString();
  return {
    title:
      assetTitle(item) +
      (info ? " · " + date.slice(0, 16).replace("T", " ") + " UTC" : ""),
    body:
      [
        item.description,
        info &&
          "**" +
            (info.source === "test" || info.receiver?.generated
              ? "Generated "
              : "Recorded ") +
            (item.audio ? "audio" : "IQ") +
            "** · " +
            date,
        info && tuningText(info.settings),
        info && assetStats(item),
        assetMarkdown(item)
      ]
        .filter(Boolean)
        .join("\n\n") + "\n\n",
    decoder: info?.settings.decoder,
    attachments: [item.id],
    folder: info?.settings.decoder === "meteor" ? "Meteor-M" : undefined
  };
};
export const passNote = (
  settings: Settings,
  status: MeteorStatus | null,
  pictures: Asset[],
  recording?: Asset,
  source?: string
): NoteTarget => {
  const info = recording?.recording?.info;
  const time = info?.startedAt ?? status?.captureTimeUtc;
  const when = time ?? new Date().toISOString();
  const generated =
    source === "test" || info?.source === "test" || info?.receiver?.generated;
  // A replay can run with different live receiver settings, or no recorded RF settings at all.
  const rf = info?.settings ?? (source === "live" ? settings : undefined);
  const m = settings.meteor;
  return {
    title:
      satelliteName(m.satellite) +
      (time ? " · " : " · logged ") +
      when.slice(0, 16).replace("T", " ") +
      " UTC",
    decoder: "meteor",
    folder: "Meteor-M",
    attachments: [
      ...pictures.map((p) => p.id),
      ...(recording ? [recording.id] : [])
    ],
    body: [
      generated ? "## Generated IQ test" : "## Pass log",
      tuningText(settings) +
        " · " +
        m.mode.toUpperCase() +
        " · " +
        m.symbolRate / 1000 +
        " ksym/s",
      rf &&
        [
          rf.gain === null
            ? "Auto gain"
            : rf.gain + " " + (info?.receiver?.gain?.unit ?? "dB") + " gain",
          rf.ppm + " ppm"
        ].join(" · "),
      status &&
        status.frames +
          " frames · " +
          status.packets +
          " packets · " +
          status.strips +
          " image strips",
      recording && assetMarkdown(recording),
      ...pictures.map((p) => assetMarkdown(p)),
      "## Observations\n\n"
    ]
      .filter(Boolean)
      .join("\n\n")
  };
};
