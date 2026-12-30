// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("isolates listen rules when switching control frequencies", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {primary} = model().p25;
  act(() =>
    model().p25.setP25Config((current) => ({...current, defaultListen: false}))
  );
  expect(model().p25.p25Config.defaultListen).toBe(false);
  act(() =>
    model().hardware.setSettings({
      ...defaults,
      decoder: "p25",
      channel: primary + 12500
    })
  );
  expect(model().p25.primary).toBe(primary + 12500);
  expect(model().p25.p25Config.defaultListen).toBe(true);
});
