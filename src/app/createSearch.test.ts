// @vitest-environment jsdom
import {it, expect} from "vitest";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("refuses an idle search and preserves the tuning lock", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  expect(() => model().acquisition.acquireFrequencySearch(25)).toThrow(
    "receiver operation"
  );
  expect(model().hardware.findLock.current).toBe(false);
});
