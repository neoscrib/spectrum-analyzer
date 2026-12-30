// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("rejects a manual retune during replay and keeps the live settings", async () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {settings} = model().hardware;
  act(() => model().hardware.setSource("replay"));
  await act(async () => {
    expect(await model().tuning.apply({...settings, decoder: "none"})).toBe(
      false
    );
  });
  expect(model().hardware.error).toMatch(/Stop replay/);
  expect(model().hardware.settings).toBe(settings);
});
