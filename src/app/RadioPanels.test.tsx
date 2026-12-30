// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";

import {RadioPanels} from "./RadioPanels";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("opens and collapses the broadcast multiplex independently from RDS", () => {
  const ui = mountAnalyzer(<RadioPanels />);
  const {model} = ui;
  const toggle = ui.getByRole("button", {name: "Multiplex spectrum"});
  fireEvent.click(toggle);
  expect(model().plotState.multiplexEnabled).toBe(true);
  fireEvent.click(toggle);
  expect(model().plotState.multiplexEnabled).toBe(false);
});
