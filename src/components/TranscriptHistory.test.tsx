import {expect, it} from "vitest";
import {request} from "../transcription/transcription.fixture";
import {textExport} from "./TranscriptHistory";

it("exports timestamp, frequency and the status for a transmission with no text", () => {
  const exported = textExport([
    {
      ...request("one"),
      text: "",
      language: "en",
      model: "model",
      provider: "test",
      status: "filtered",
      inferenceDurationMs: 1,
      queueDurationMs: 1,
      segments: [],
      chunks: 1
    }
  ]);
  expect(exported).toContain("1970-01-01T00:00:01.000Z");
  expect(exported).toContain("162.425000 MHz");
  expect(exported).toContain("[filtered]");
});
