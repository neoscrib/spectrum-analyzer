import {expect, it} from "vitest";
import {config, receiver, setup} from "./transcription.fixture";

it("bounds the preparation-worker transport without blocking the radio", async () => {
  const {controller: c, worker} = setup();
  await c.enable();
  for (let n = 0; n < 130; n++) {
    c.pushAudio({
      epoch: "one",
      streamId: "one",
      receiver,
      samples: new Float32Array(160),
      sampleRate: 16000,
      channels: 1,
      startSeconds: n * 0.01,
      referenceMs: 0,
      gate: true
    });
  }
  expect(c.getSnapshot().inputDrops).toBe(2);
  expect(
    worker.postMessage.mock.calls.filter(
      ([message]) => message.type === "audio"
    )
  ).toHaveLength(128);
  await c.dispose();
  expect(c.getSnapshot().runtime).toBeUndefined();
});

it("switches models by disposing the old context and retains English provider isolation", async () => {
  const {controller: c, provider} = setup();
  await c.enable();
  await c.configure({...config(), model: "tiny.en-q5_1"});
  expect(provider.dispose).toHaveBeenCalledTimes(1);
  expect(provider.initialize).toHaveBeenCalledTimes(2);
  expect(c.getConfig().model).toBe("tiny.en-q5_1");
  await c.dispose();
});

it("updates a receiver's alias without rewriting previous snapshots or duplicating the receiver", async () => {
  const {controller} = setup();
  await controller.enable();
  const push = (label: string) =>
    controller.pushAudio({
      epoch: "1",
      streamId: "a",
      receiver: {...receiver, label},
      samples: new Float32Array(80),
      sampleRate: 8000,
      channels: 1,
      startSeconds: 0,
      referenceMs: 0,
      gate: true
    });
  push("Talkgroup 42");
  const original = controller.getSnapshot().receivers;
  push("Dispatch");
  expect(original.map((r) => r.label)).toEqual(["Talkgroup 42"]);
  expect(controller.getSnapshot().receivers.map((r) => r.label)).toEqual([
    "Dispatch"
  ]);
  await controller.dispose();
});
