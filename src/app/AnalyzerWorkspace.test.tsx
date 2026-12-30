// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";

import {AnalyzerWorkspace} from "./AnalyzerWorkspace";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("preserves the selected decoder and receiver when the operator hides the RF spectrum", () => {
  const ui = mountAnalyzer(<AnalyzerWorkspace />);
  const {model} = ui;
  const {radio} = model().hardware;
  fireEvent.click(ui.getByLabelText("Show spectrum & waterfall"));
  expect(model().hardware.radio).toBe(radio);
  expect(ui.getByLabelText("Decoder")).toBeTruthy();
  expect(ui.getByLabelText("Receiver")).toBeTruthy();
  expect(ui.getByLabelText("Recording")).toBeTruthy();
});
