// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";
import {selectDecoder} from "../decoder-settings";

import {ChannelFields} from "./ChannelFields";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("switches the frequency field to six decimal places for P25", () => {
  const ui = mountAnalyzer(<ChannelFields />);
  const {model} = ui;
  expect(ui.getByLabelText("Decoder frequency").getAttribute("step")).toBe(
    "0.0001"
  );
  act(() => model().hardware.setSettings(selectDecoder(defaults, "p25")));
  expect(ui.getByLabelText("Control frequency").getAttribute("step")).toBe(
    "0.000001"
  );
});
