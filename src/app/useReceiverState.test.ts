// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("saves source preferences without the bridge credential", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {sourceOptions, setSourceOptions} = model().hardware;
  act(() =>
    setSourceOptions({
      ...sourceOptions,
      url: "ws://localhost:9880",
      token: "private"
    })
  );
  const saved = localStorage.getItem("spectrum-source");
  expect(saved).toContain("9880");
  expect(saved).not.toContain("private");
});

it("keeps the receiver usable when source preference storage is denied", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  const {model} = mountAnalyzer();
  act(() =>
    model().hardware.setSourceOptions({
      ...model().hardware.sourceOptions,
      kind: "hackrf"
    })
  );
  expect(model().hardware.sourceOptions.kind).toBe("hackrf");
});
