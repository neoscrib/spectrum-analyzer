// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {fireEvent} from "@testing-library/react";

import {AudioControls} from "./AudioControls";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("scales the volume slider to the player gain", () => {
  const ui = mountAnalyzer(<AudioControls />);
  const {model} = ui;
  expect(ui.getByRole("region", {name: "Audio output"})).toBeTruthy();
  expect(ui.queryByRole("button", {name: "Audio output"})).toBeNull();
  const volume = vi.spyOn(model().hardware.audio, "setVolume");
  fireEvent.change(ui.getByLabelText("Audio volume"), {target: {value: "26"}});
  expect(volume).toHaveBeenCalledWith(0.26);
  expect(model().hardware.volume).toBe(26);
});

it("changes stereo output without restarting the multiplex decoder", () => {
  const ui = mountAnalyzer(<AudioControls />);
  const {model} = ui;
  const {radio} = model().hardware;
  const stereo = vi.spyOn(radio, "setWfmStereo");
  const retune = vi.spyOn(radio, "update");
  fireEvent.change(ui.getByLabelText("Audio mode"), {target: {value: "mono"}});
  expect(stereo).toHaveBeenCalledWith(false);
  expect(model().hardware.settings.stereo).toBe(false);
  expect(retune).not.toHaveBeenCalled();
});
