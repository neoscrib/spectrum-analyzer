// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("reports an idle recording request without locking the receiver", async () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  await act(async () => {
    await model().recordings.recordNow({
      kind: "wav",
      seconds: 10,
      mode: "library"
    });
  });
  expect(model().hardware.error).toContain("unavailable");
  expect(model().hardware.recordIntent.current).toBe(false);
});
