// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act, fireEvent} from "@testing-library/react";

import {DecoderControls} from "./DecoderControls";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("allows decoder switching but locks selection during replay", () => {
  const ui = mountAnalyzer(<DecoderControls />);
  const {model} = ui;
  const select = ui.getByLabelText("Decoder");
  fireEvent.change(select, {target: {value: "none"}});
  expect(ui.queryByLabelText("Decoder frequency")).toBeNull();
  expect(ui.queryByLabelText("Channel width")).toBeNull();
  fireEvent.change(select, {target: {value: "am"}});
  expect(ui.getByLabelText("Channel width")).toBeTruthy();
  expect(model().hardware.settings.decoder).toBe("am");
  expect(ui.queryByLabelText("Audio mode")).toBeNull();
  act(() => model().hardware.setSource("replay"));
  expect(select.hasAttribute("disabled")).toBe(true);
});
