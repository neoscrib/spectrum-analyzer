// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {fireEvent} from "@testing-library/react";
import {mountAnalyzer} from "../test/AnalyzerHarness";
import {ProcessingControls} from "./ProcessingControls";

it("persists the spectrum preference without retuning", () => {
  const {model, getByLabelText} = mountAnalyzer(<ProcessingControls />);
  const retune = vi.spyOn(model().hardware.radio, "update");
  const plots = getByLabelText("Show spectrum & waterfall");
  fireEvent.click(plots);
  expect(model().plotState.spectrumDisplayed).toBe(false);
  expect(localStorage.getItem("spectrum-show-rf-plots")).toBe("false");
  fireEvent.click(plots);
  expect(model().plotState.spectrumDisplayed).toBe(true);
  expect(retune).not.toHaveBeenCalled();
});
