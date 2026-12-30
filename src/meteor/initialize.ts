import type {DecoderModule} from "../wasm-meteor/meteor";
import type {Settings} from "../model";
import {referenceSettings, type DecoderInput} from "./model";
import {validateSettings} from "./settings";
import {validateReplay} from "./replay";
import {createReplayTuning} from "./replay-tuning";
import {parseTle, tleAgeDays} from "./tracking";

export interface MeteorSession {
  settings: ReturnType<typeof referenceSettings>;
  replayTuning: ReturnType<typeof createReplayTuning> | undefined;
  orbit: ReturnType<typeof parseTle> | undefined;
  pointer: number;
}

export const initializeMeteor = (
  s: Settings,
  native: DecoderModule,
  input: DecoderInput
): MeteorSession => {
  const settings = referenceSettings(s, input);
  const problem =
    validateSettings(settings) ||
    (input.replay && validateReplay(input.replay, settings));
  if (problem) {
    throw Error(problem);
  }
  const replayTuning = input.replay
    ? createReplayTuning(settings, input.replay)
    : undefined;
  const orbit =
    !input.replay && settings.doppler
      ? parseTle(settings.tle, settings.satellite)
      : undefined;
  if (orbit && Math.abs(tleAgeDays(orbit)) > 14) {
    throw Error(
      "Refresh Meteor orbital elements before enabling live Doppler (TLE older than 14 days)."
    );
  }
  native._browser_init(
    input.sampleRate,
    settings.symbolRate,
    Number(settings.mode === "oqpsk"),
    Number(settings.nrzm),
    Number(settings.interleaved)
  );
  native._browser_reacquire_after(
    input.replay?.reacquireSeconds ??
      (input.replay ? 0 : s.meteor.reacquireSeconds)
  );
  const limit = input.replay
    ? input.replay.carrierLimitHz
    : settings.carrierLimitHz;
  if (limit !== undefined) {
    native._browser_carrier_limit(limit);
  }
  const pointer = native._malloc(65536 * 8);
  if (!pointer) {
    native._browser_close();
    throw Error("Meteor could not allocate its input buffer.");
  }

  return {settings, replayTuning, orbit, pointer};
};
