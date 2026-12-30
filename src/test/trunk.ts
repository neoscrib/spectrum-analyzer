import type {P25Status} from "../p25/model";

export const lockedControl = (seconds = 5): P25Status => ({
  seconds,
  valid: 200,
  invalid: 0,
  frames: 200,
  voiceFrames: 2,
  channels: 1,
  audioTalkgroup: 0,
  controlLocked: true,
  quality: {seconds: 5, validPerSecond: 40, rejectedPercent: 0}
});
