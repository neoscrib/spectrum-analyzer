// @vitest-environment jsdom
import {afterEach, expect, it} from "vitest";
import {cleanup, fireEvent, render} from "@testing-library/react";
import {receiver} from "../transcription/transcription.fixture";
import type {TransmissionTranscript} from "../transcription/types";
import {TranscriptRow} from "./TranscriptRow";

afterEach(cleanup);

const row: TransmissionTranscript = {
  id: "one",
  receiver: {
    ...receiver,
    label: "NFM",
    signalLevelDbfs: -23,
    recordingFilename: "weather.cu8"
  },
  startedAt: 1000,
  endedAt: 3500,
  durationMs: 2500,
  text: "Expect light snow.",
  language: "en",
  model: "model",
  provider: "test",
  status: "completed",
  inferenceDurationMs: 390,
  queueDurationMs: 80,
  noSpeechProbability: 0.02,
  segments: [],
  chunks: 1
};

it("shows speech and channel once and keeps detailed timings and probabilities in the disclosure", () => {
  const ui = render(<TranscriptRow row={row} />);
  const article = ui.getByRole("article");
  const label = ui.getByText("NFM");
  const header = label.closest("summary");
  expect(header?.textContent?.match(/NFM/g)).toHaveLength(1);
  expect(header?.textContent).toContain("162.425000 MHz · test");
  expect(header?.textContent).toContain("2.50 s");
  expect(article.querySelector("time")?.dateTime).toBe(
    "1970-01-01T00:00:01.000Z"
  );
  expect(ui.getByText(row.text).closest("details")).toBeNull();
  const details = ui.getByText(/Inference 0.39 s/).closest("details");
  expect(details?.open).toBe(false);
  fireEvent.click(label);
  expect(details?.open).toBe(true);
  expect(details?.textContent).toContain(
    "Queue 0.08 s · -23.0 dBFS · IQ weather.cu8"
  );
  expect(details?.textContent).toContain("No-speech probability 0.020");
});

it("shows radio identity, partial text and errors without expanding the row", () => {
  const partial: TransmissionTranscript = {
    ...row,
    receiver: {
      ...receiver,
      modulation: "P25 Phase II",
      sourceRadioId: 19,
      slot: 2
    },
    status: "failed",
    truncated: true,
    error: "Inference interrupted"
  };
  const ui = render(<TranscriptRow row={partial} />);
  expect(ui.getByText(/Radio 19 · Slot 2/).closest("summary")).toBeTruthy();
  expect(ui.getByText(/Text limit reached/).closest("details")).toBeNull();
  expect(ui.getByText("Inference interrupted").closest("details")).toBeNull();
  ui.rerender(<TranscriptRow row={{...row, text: "", status: "filtered"}} />);
  expect(ui.getByText("No speech / too brief")).toBeTruthy();
});
