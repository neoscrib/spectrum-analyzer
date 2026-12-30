import {expect, it} from "vitest";
import {workerScope} from "../test/worker";

it("reports a premature recognition request against the original request ID", async () => {
  const {send, deliver} = workerScope();
  await import("./inference.worker");
  await deliver({id: 14, type: "transcribe"});
  expect(send).toHaveBeenCalledWith({
    id: 14,
    error: expect.stringContaining("Initialize")
  });
});
