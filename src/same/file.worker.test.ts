import {expect, it} from "vitest";
import {workerScope} from "../test/worker";

it("reports an invalid audio file and closes the worker", async () => {
  const {send, deliver, close} = workerScope();
  await import("./file.worker");
  await deliver({
    file: new File([new Uint8Array(20)], "broken.wav"),
    attention: false
  });
  expect(send).toHaveBeenCalledWith({
    type: "error",
    message: expect.stringContaining("WAV")
  });
  expect(close).toHaveBeenCalledOnce();
});
