import {required} from "../required.ts";
import {expect, it, vi} from "vitest";
import type {TranscriptionEvent} from "./types";
import {result, request, setup} from "./transcription.fixture";

it("serializes isolated receivers, bounds overflow, and emits lifecycle events", async () => {
  const {controller: c, provider, waiting, worker} = setup();
  const events: TranscriptionEvent[] = [];
  c.onEvent((e) => events.push(e));
  await c.enable();
  const first = request("first");
  c.receive({type: "started", transmission: first});
  c.receive({type: "segment", request: first});
  c.receive({type: "ended", transmission: first, discarded: false});
  for (let i = 0; i < 10; i++) {
    c.enqueue(request(String(i)));
  }
  expect(c.getSnapshot().queueDepth).toBe(8);
  expect(c.getSnapshot().dropped).toBe(2);
  expect(provider.transcribe).toHaveBeenCalledTimes(1);
  waiting.shift()!.resolve(result);
  await vi.waitFor(() => expect(provider.transcribe).toHaveBeenCalledTimes(2));
  expect(c.getSnapshot().rows.find((r) => r.id === "first")?.receiver.id).toBe(
    "first"
  );
  expect(events.map((e) => e.type)).toEqual(
    expect.arrayContaining([
      "model.loading",
      "model.ready",
      "transmission.started",
      "transmission.completed",
      "transcription.queued",
      "transcription.started",
      "transcription.completed",
      "transcription.dropped"
    ])
  );
  await c.disable();
  expect(worker.terminate).toHaveBeenCalled();
  expect(provider.dispose).toHaveBeenCalled();
  waiting.shift()!.resolve(result);
  await Promise.resolve();
  expect(c.getSnapshot().processed).toBe(1);
  expect(c.getSnapshot().queueDepth).toBe(0);
});

it("recovers a provider failure and reinitializes before the next receiver", async () => {
  const {controller: c, provider, waiting} = setup();
  await c.enable();
  c.enqueue(request("bad"));
  c.enqueue(request("good"));
  waiting.shift()!.reject(Error("native failed"));
  await vi.waitFor(() => expect(provider.initialize).toHaveBeenCalledTimes(2));
  waiting.shift()!.resolve(result);
  await vi.waitFor(() => expect(c.getSnapshot().processed).toBe(1));
  expect(c.getSnapshot().failed).toBe(1);
  expect(required(c.getSnapshot().rows[0]).status).toBe("failed");
  await c.dispose();
});

it("keeps PCM out of history and public events, including dropped and benchmark requests", async () => {
  const {controller: c, waiting} = setup();
  const events: TranscriptionEvent[] = [];
  c.onEvent((e) => events.push(e));
  await c.enable();
  const tx = request("private-pcm");
  c.receive({type: "started", transmission: tx});
  c.enqueue(tx);
  c.receive({type: "ended", transmission: tx, discarded: false});
  for (let i = 0; i < 10; i++) {
    c.enqueue(request(`overflow-${i}`));
  }
  expect(
    c.getSnapshot().rows.every((r) => !("audio" in r) && !("prompt" in r))
  ).toBe(true);
  expect(
    events.every((e) => !e.transmission || !("audio" in e.transmission))
  ).toBe(true);
  waiting.shift()!.resolve(result);
  await vi.waitFor(() => expect(c.getSnapshot().processed).toBe(1));
  expect(() => structuredClone(c.getSnapshot().rows)).not.toThrow();
  await c.dispose();
});
