// @vitest-environment jsdom
import {it, expect} from "vitest";

it("reports an actionable error before starting an analyzer without a mount point", async () => {
  await expect(import("./main")).rejects.toThrow(
    "Missing analyzer mount point"
  );
});
