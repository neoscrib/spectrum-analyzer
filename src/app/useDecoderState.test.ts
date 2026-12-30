// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("clears stale images and provenance together on Meteor reset", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  act(() => {
    model().signals.setMeteorCapture("pass.cu8");
    model().signals.setMeteorConstellation(Float32Array.of(0, 1));
  });
  act(() => model().signals.resetMeteor());
  expect(model().signals.meteorCapture).toBeUndefined();
  expect(model().signals.meteorConstellation).toBeNull();
});
