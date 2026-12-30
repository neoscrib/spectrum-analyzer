// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("stops the multiplex stream when leaving WFM and restores it on return", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const spy = vi.spyOn(model().hardware.radio, "setWfmMultiplex");
  act(() => model().plotState.setMultiplexOpen(true));
  act(() => model().hardware.setSettings({...defaults, decoder: "none"}));
  act(() => model().hardware.setSettings(defaults));
  expect(spy.mock.calls).toEqual([[true], [false], [true]]);
});
