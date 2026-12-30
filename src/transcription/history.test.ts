import {expect, it} from "vitest";
import {validateTranscription} from "./config";
import {retainedTranscripts, type StoredTranscript} from "./history";
import {config} from "./transcription.fixture";

it("expires text history by save time, and limits storage and row count", () => {
  const rows: StoredTranscript[] = [1, 2, 3].map((n) => ({
    id: String(n),
    savedAt: n * 3600000,
    bytes: 600000,
    transcript: {} as never
  }));
  expect(
    retainedTranscripts(
      rows,
      {retentionHours: 2, storageMb: 1},
      4 * 3600000
    ).map((r) => r.id)
  ).toEqual(["3"]);
  expect(
    retainedTranscripts(rows, {retentionHours: 1, storageMb: 10}, 5 * 3600000)
  ).toEqual([]);
  expect(() => validateTranscription({...config(), overlapMs: 30000})).toThrow(
    /transcription/i
  );
  expect(() => validateTranscription({...config(), model: "unknown"})).toThrow(
    /transcription/i
  );
  expect(() =>
    validateTranscription({...config(), model: "silero-v6.2.0"})
  ).toThrow(/transcription/i);
});
