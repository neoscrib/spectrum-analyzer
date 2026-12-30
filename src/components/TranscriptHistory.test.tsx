// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render} from "@testing-library/react";
import {request, setup} from "../transcription/transcription.fixture";
import type {TransmissionTranscript} from "../transcription/types";
import {textExport, TranscriptHistory} from "./TranscriptHistory";

afterEach(cleanup);

const transcript = (
  text: string,
  startedAt: number
): TransmissionTranscript => ({
  ...request(String(startedAt)),
  startedAt,
  text,
  language: "en",
  model: "model",
  provider: "test",
  status: text ? "completed" : "filtered",
  inferenceDurationMs: 1,
  queueDurationMs: 1,
  segments: [],
  chunks: 1
});

it("exports timestamp, frequency and the status for a transmission with no text", () => {
  const exported = textExport([transcript("", 1000)]);
  expect(exported).toContain("1970-01-01T00:00:01.000Z");
  expect(exported).toContain("162.425000 MHz");
  expect(exported).toContain("[filtered]");
});

it("displays newest matches first, keeps exports chronological and resumes following at the top", () => {
  const {controller} = setup();
  const rows = [
    transcript("Unit one", 1000),
    transcript("Stand by", 2000),
    transcript("Unit two", 3000)
  ];
  const history = (items: TransmissionTranscript[]) => (
    <TranscriptHistory
      controller={controller}
      receivers={[]}
      state={{...controller.getSnapshot(), rows: items}}
      run={vi.fn<() => Promise<void>>()}
      setError={vi.fn<() => void>()}
    />
  );
  const ui = render(history(rows));
  const visible = () =>
    ui
      .getAllByRole("article")
      .map((article) => article.querySelector(".transcript-text")?.textContent);
  expect(visible()).toEqual(["Unit two", "Stand by", "Unit one"]);
  fireEvent.change(ui.getByLabelText("Search transcripts"), {
    target: {value: "unit"}
  });
  expect(visible()).toEqual(["Unit two", "Unit one"]);
  expect(textExport(rows)).toMatch(/Unit one[\s\S]*Unit two/);

  const log = ui.getByLabelText("Transcript history");
  log.scrollTop = 80;
  fireEvent.keyDown(log, {key: "PageDown"});
  fireEvent.scroll(log);
  const follow = ui.getByLabelText("Follow latest");
  expect(follow).toHaveProperty("checked", false);
  ui.rerender(history([...rows, transcript("Unit three", 4000)]));
  expect(log.scrollTop).toBe(80);
  fireEvent.click(follow);
  expect(log.scrollTop).toBe(0);
  expect(visible()).toEqual(["Unit three", "Unit two", "Unit one"]);
});

it("shows, searches and exports an NXDN speaker ID and alias", () => {
  const {controller} = setup();
  const row = transcript("Unit calling", 1000);
  row.receiver = {
    id: "nxdn:6:tg:42",
    modulation: "NXDN48",
    label: "Dispatch · Talkgroup 42 · RAN 6",
    frequencyHz: 438512500,
    source: "replay",
    sourceRadioId: 1001,
    sourceRadioAlias: "North crew"
  };
  const ui = render(
    <TranscriptHistory
      controller={controller}
      receivers={[row.receiver]}
      state={{...controller.getSnapshot(), rows: [row]}}
      run={vi.fn<() => Promise<void>>()}
      setError={vi.fn<() => void>()}
    />
  );
  const search = ui.getByLabelText("Search transcripts");
  for (const value of ["1001", "north crew", "Talkgroup 42"]) {
    fireEvent.change(search, {target: {value}});
    expect(ui.getByRole("article").textContent).toContain(
      "Radio 1001 (North crew)"
    );
  }
  fireEvent.change(search, {target: {value: "1002"}});
  expect(ui.queryByRole("article")).toBeNull();
  expect(textExport([row])).toContain("Radio 1001 (North crew)");
});
