// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act, fireEvent} from "@testing-library/react";

import {selectDecoder} from "../decoder-settings";
import {defaults} from "../model";
import {AudioModes} from "./AudioModes";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("pauses playback when speeding up a WWV test", () => {
  const ui = mountAnalyzer(<AudioModes />);
  const {model} = ui;
  act(() => {
    model().hardware.setSettings(selectDecoder(defaults, "wwv"));
    model().hardware.setSource("test");
    model().hardware.setTestSpeed(1);
  });
  const pause = vi.spyOn(model().hardware.audio, "pause");
  fireEvent.change(ui.getByLabelText("WWV test speed"), {
    target: {value: "16"}
  });
  expect(model().hardware.testSpeed).toBe(16);
  expect(pause).toHaveBeenCalledOnce();
});
