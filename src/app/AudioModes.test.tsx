// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {fireEvent} from "@testing-library/react";

import {AudioModes} from "./AudioModes";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("changes stereo output without restarting the multiplex decoder", () => {
  const ui = mountAnalyzer(<AudioModes />);
  const {model} = ui;
  const {radio} = model().hardware;
  const stereo = vi.spyOn(radio, "setWfmStereo");
  const retune = vi.spyOn(radio, "update");
  fireEvent.change(ui.getByLabelText("Audio mode"), {target: {value: "mono"}});
  expect(stereo).toHaveBeenCalledWith(false);
  expect(model().hardware.settings.stereo).toBe(false);
  expect(retune).not.toHaveBeenCalled();
});
