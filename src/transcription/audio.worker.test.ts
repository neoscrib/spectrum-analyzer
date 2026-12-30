import {expect, it, vi} from "vitest";
import {workerScope} from "../test/worker";

it("acknowledges transferred audio bytes even before preparation is configured", async () => {
  vi.useFakeTimers();
  const {send, deliver} = workerScope();
  await import("./audio.worker");
  await deliver({type: "audio", packet: {samples: new Float32Array(42)}});
  expect(send).toHaveBeenCalledWith({type: "ack", bytes: 168});
});
