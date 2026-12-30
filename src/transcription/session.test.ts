import {required} from "../required.ts";
import {expect, it, vi} from "vitest";
import type {TranscriptHistory} from "./history";
import {TranscriptionController} from "./controller";
import type {TransmissionTranscript} from "./types";
import {config, request, setup} from "./transcription.fixture";

it("retains newly received old-dated replay results when the display is full", async () => {
  const {controller: c} = setup();
  await c.enable();
  for (let i = 0; i < 205; i++) {
    c.enqueue({...request(String(i)), startedAt: 1000000 - i * 1000});
  }
  expect(c.getSnapshot().rows).toHaveLength(200);
  expect(c.getSnapshot().rows.some((r) => r.id === "204")).toBe(true);
  expect(c.getSnapshot().rows.some((r) => r.id === "9")).toBe(false);
  expect(c.getSnapshot().rows.some((r) => r.id === "0")).toBe(true);
  await c.dispose();
});

it("does not restore stale rows after manual deletion", async () => {
  let resolve!: (rows: TransmissionTranscript[]) => void;
  const history = {
    load: () =>
      new Promise<TransmissionTranscript[]>((r) => {
        resolve = r;
      }),
    clear: vi.fn<() => Promise<void>>(async () => {})
  } as unknown as TranscriptHistory;
  const c = new TranscriptionController({
    config: {...config(), persist: true},
    history
  });
  const pending = c.restoreHistory();
  await c.clearHistory();
  resolve([
    {...request("old"), text: "stale"} as unknown as TransmissionTranscript
  ]);
  await pending;
  expect(c.getSnapshot().rows).toEqual([]);
  await c.dispose();
});

it("selects saved history by save order before displaying RF chronology", async () => {
  const oldDate = {
    ...request("recently-saved-replay"),
    startedAt: 1,
    status: "completed"
  } as unknown as TransmissionTranscript;
  const others = Array.from({length: 205}, (_, i) => ({
    ...oldDate,
    id: String(i),
    startedAt: 1000000 + i
  }));
  const history = {
    load: async () => [oldDate, ...others]
  } as unknown as TranscriptHistory;
  const c = new TranscriptionController({
    config: {...config(), persist: true},
    history
  });
  await c.restoreHistory();
  expect(c.getSnapshot().rows).toHaveLength(200);
  expect(required(c.getSnapshot().rows[0]).id).toBe(oldDate.id);
  await c.dispose();
});
