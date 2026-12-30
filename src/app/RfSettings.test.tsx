// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";

import {RfSettings} from "./RfSettings";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("keeps frequency correction in the draft until explicitly applied", () => {
  const ui = mountAnalyzer(<RfSettings />);
  const {model} = ui;
  const ppm = ui.getByLabelText("Frequency correction");
  fireEvent.change(ppm, {target: {value: "4"}});
  expect(model().hardware.settings.ppm).not.toBe(4);
  fireEvent.click(ui.getByRole("button", {name: "Apply RF settings"}));
  expect(model().hardware.settings.ppm).toBe(4);
});
