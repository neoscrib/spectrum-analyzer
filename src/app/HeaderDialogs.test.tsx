// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act, fireEvent} from "@testing-library/react";
import "../test/dialog";
import {HeaderDialogs} from "./HeaderDialogs";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("lazily opens the notebook and dismisses it from its labeled close control", async () => {
  const ui = mountAnalyzer(<HeaderDialogs />);
  const {model} = ui;
  expect(ui.queryByRole("dialog")).toBeNull();
  act(() => model().workspace.setNotesOpen(true));
  fireEvent.click(await ui.findByLabelText("Close notes"));
  expect(model().workspace.notesOpen).toBe(false);
});
