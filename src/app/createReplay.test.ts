// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("keeps replay bias changes out of the live Meteor configuration", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {radio, settings} = model().hardware;
  const command = {action: "apply" as const, biasHz: -1500};
  const bias = vi.spyOn(radio, "setMeteorBias");
  act(() => model().hardware.setSource("replay"));
  act(() => model().replayActions.meteorBiasControl(command));
  expect(bias).toHaveBeenCalledWith(command);
  expect(model().hardware.settings.meteor).toEqual(settings.meteor);
});
