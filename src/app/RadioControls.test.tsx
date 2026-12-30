// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {RadioControls} from "./RadioControls";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("locks receiver selection while samples are flowing", () => {
  const ui = mountAnalyzer(<RadioControls />);
  const {model} = ui;
  const select = ui.getByLabelText("Radio source");
  expect(select.hasAttribute("disabled")).toBe(false);
  act(() => model().hardware.setSource("live"));
  expect(select.hasAttribute("disabled")).toBe(true);
});
