import {SameHistory} from "./history";
import {TEST_HEADER} from "./fixtures";
import {required} from "../required";
import type {SameBatch, SameNativeEvent, SameRecord} from "./model";

export const reference = new Date("2026-11-24T18:30:00Z");

export const batch = (...events: SameNativeEvent[]): SameBatch => ({
  stream: "nfm@162425000",
  frequency: 162425000,
  sampleRate: 24000,
  sourceSeconds: 0,
  processingMs: 0,
  events
});

export const alertRecord = (): SameRecord => {
  const history = new SameHistory();
  history.ingest(
    batch({kind: "burst", raw: TEST_HEADER, bytes: [], seconds: 0}),
    reference
  );
  return required(history.records[0]);
};
