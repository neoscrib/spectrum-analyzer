// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("keeps a single radio and player across display and decoder changes", async () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {radio, audio} = model().hardware;
  act(() => model().plotState.setFloor(-80));
  await act(async () => {
    await model().tuning.apply({...defaults, decoder: "none"});
  });
  expect(model().hardware.radio).toBe(radio);
  expect(model().hardware.audio).toBe(audio);
  expect(model().display.displaySettings.decoder).toBe("none");
  ui.unmount();
  expect(radio.isRunning).toBe(false);
});
