// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent} from "@testing-library/react";

import {AppHeader} from "./AppHeader";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("opens notes from the keyboard-accessible toolbar and reports the expanded state", () => {
  const ui = mountAnalyzer(<AppHeader />);
  const {model} = ui;
  const notes = ui.getByRole("button", {name: "Operator's Notes"});
  fireEvent.click(notes);
  expect(notes.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(ui.getByLabelText("Receiver help"));
  expect(model().workspace.help).toBe(true);
});
