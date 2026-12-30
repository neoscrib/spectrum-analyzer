import {expect, it, vi} from "vitest";
import {verifyModel} from "./model-store";
import {speechModel} from "./models";

it("reports the secure-context requirement before attempting model verification", async () => {
  vi.stubGlobal("crypto", {});
  try {
    await expect(
      verifyModel(new ArrayBuffer(0), speechModel("tiny.en"))
    ).rejects.toThrow("HTTPS or localhost");
  } finally {
    vi.unstubAllGlobals();
  }
});
