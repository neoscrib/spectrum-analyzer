import {expect, it} from "vitest";
import {askWorker} from "./client";

it("returns service worker replies and surfaces offline setup errors", async () => {
  const worker = {
    postMessage(
      _message: unknown,
      transfer?: Transferable[] | StructuredSerializeOptions
    ) {
      const port = Array.isArray(transfer) ? transfer[0] : undefined;
      if (!(port instanceof MessagePort)) {
        throw Error("Missing reply channel");
      }
      port.postMessage({error: "Insufficient storage"});
      port.close();
    }
  };
  await expect(askWorker(worker, "SAVE_OFFLINE")).rejects.toThrow(
    "Insufficient storage"
  );
});
