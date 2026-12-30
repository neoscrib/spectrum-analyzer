// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {fireEvent} from "@testing-library/react";

import {AudioControls} from "./AudioControls";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("scales the volume slider to the player gain", () => {
  const ui = mountAnalyzer(<AudioControls />);
  const {model} = ui;
  const volume = vi.spyOn(model().hardware.audio, "setVolume");
  fireEvent.change(ui.getByLabelText("Audio volume"), {target: {value: "26"}});
  expect(volume).toHaveBeenCalledWith(0.26);
  expect(model().hardware.volume).toBe(26);
});
