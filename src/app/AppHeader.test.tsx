// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act, fireEvent} from "@testing-library/react";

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

it("reports the decoder frequency or the capture center in spectrum-only mode", () => {
  const {model, getByText, getByRole} = mountAnalyzer(<AppHeader />);
  const {setSettings, setSource} = model().hardware;
  expect(getByRole("status").textContent).toBe("Receiver disconnected");
  act(() => {
    setSource("test");
    setSettings((s) => ({
      ...s,
      center: 101000000,
      channel: 101100000,
      decoder: "wfm"
    }));
  });
  expect(getByRole("status").textContent).toBe("Generated test signal");
  expect(getByText("101.1000").textContent).toContain("MHz");
  act(() => setSettings((s) => ({...s, decoder: "none"})));
  expect(getByText("Spectrum only")).toBeTruthy();
  expect(getByText("101.0000").textContent).toContain("MHz");
});
