import {expect, it} from "vitest";
import {validateTranscription, transcriptionDefaults} from "./config";

it("rejects invalid segment lengths and VAD levels before audio starts", () => {
  expect(() => validateTranscription(transcriptionDefaults)).not.toThrow();
  for (const patch of [{vadThreshold: 1.5}, {maxMs: 10}, {threads: 0}]) {
    expect(() =>
      validateTranscription({...transcriptionDefaults, ...patch})
    ).toThrow(/valid transcription/);
  }
});
