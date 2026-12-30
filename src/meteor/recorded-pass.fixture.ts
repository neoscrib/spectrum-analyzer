import {readFileSync} from "node:fs";
import {homedir} from "node:os";
import {join, resolve} from "node:path";
import {isRecord, isList, parseRecord, finite} from "../json.ts";

export const privateEnabled = process.env.METEOR_PRIVATE_TESTS === "1";
export const meteorArtifacts =
  process.env.METEOR_ARTIFACTS ?? resolve("../meteor-m/artifacts");

interface RecordedPass {
  profilePath: string;
  profile: Record<string, unknown>;
  file: string;
  start: number;
  channels: {apid: number; width: number; height: number; sha256: string}[];
}

export const recordedPass = (): RecordedPass => {
  const profilePath = join(
    meteorArtifacts,
    "nov20-recovered",
    "replay-settings.json"
  );
  const profile = parseRecord(readFileSync(profilePath, "utf8"));
  const {source, replay, expected} = profile;
  if (
    !isRecord(source) ||
    typeof source.name !== "string" ||
    !isRecord(replay) ||
    typeof replay.recordingStartUtc !== "string" ||
    !isRecord(expected) ||
    !isList(expected.channels) ||
    !expected.channels.length
  ) {
    throw Error("Incomplete METEOR reference profile.");
  }
  const start = Date.parse(replay.recordingStartUtc);
  if (!Number.isFinite(start)) {
    throw Error("Invalid METEOR capture time.");
  }
  const channels = expected.channels.map((channel) => {
    if (
      !isRecord(channel) ||
      !finite(channel.apid) ||
      !finite(channel.width) ||
      !finite(channel.height) ||
      typeof channel.sha256 !== "string"
    ) {
      throw Error("Invalid METEOR reference image.");
    }
    const {apid, width, height, sha256} = channel;
    return {apid, width, height, sha256};
  });
  const file =
    process.env.METEOR_CAPTURE ??
    join(homedir(), "meteor-m", "2026-11-20T15-57-20.118Z", source.name);
  return {profilePath, profile, file, start, channels};
};
