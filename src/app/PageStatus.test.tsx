// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act, fireEvent} from "@testing-library/react";

import {PageStatus} from "./PageStatus";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("lets the operator dismiss a receiver failure", () => {
  const ui = mountAnalyzer(<PageStatus />);
  const {model} = ui;
  act(() => model().hardware.setError("USB lost"));
  expect(ui.getByRole("alert").textContent).toContain("USB lost");
  fireEvent.click(ui.getByLabelText("Dismiss error"));
  expect(ui.queryByRole("alert")).toBeNull();
});
