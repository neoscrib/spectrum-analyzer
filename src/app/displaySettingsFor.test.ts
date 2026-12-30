// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("limits the replay span to the file rate and leaves the live tuner intact", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {settings} = model().hardware;
  act(() =>
    model().hardware.setReplayView({
      settings: {...settings, center: 137900000},
      sampleRate: 240000
    })
  );
  expect(model().display.displaySettings).toMatchObject({
    span: 240000,
    center: 137900000
  });
  expect(model().hardware.settings).toBe(settings);
});
