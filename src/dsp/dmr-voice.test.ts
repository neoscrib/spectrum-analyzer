import {expect, it} from "vitest";
import {VoiceTracker} from "./dmr-voice";
import {message, freq} from "../dmr/model.fixture";

it("holds back protected traffic while tracking the active lane and its expiry", () => {
  const tracker = new VoiceTracker(false, 10, 10);
  const voice = {
    ID: 1234,
    Lane: 1,
    Source: 25,
    Target: 52,
    Group: true,
    Emergency: false,
    End: false,
    Suppression: "protected" as const
  };
  expect(
    tracker.receive(message, voice, "0".repeat(54), message.At, 0, freq)
  ).toBeUndefined();
  expect(tracker.snapshot(message.At, false)[0]).toMatchObject({
    bursts: 0,
    Suppression: "protected",
    End: false
  });
  expect(tracker.snapshot(message.At + 1, false)[0]?.End).toBe(true);
  expect(tracker.snapshot(message.At + 11, false)).toEqual([]);
  tracker.dispose();
});
