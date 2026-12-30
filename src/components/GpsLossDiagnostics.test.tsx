// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {GpsDiagnostics} from "../gps/diagnostics";
import {GpsLossDiagnostics} from "./GpsLossDiagnostics";

it("updates the reporting window without enabling a nonexistent loss export", () => {
  const diagnostics = new GpsDiagnostics({
    source: "live",
    transport: "WebUSB",
    revision: 3,
    sampleRate: 2400000,
    center: 1575420000,
    format: "cu8",
    gain: null,
    ppm: 0,
    options: defaults.gps,
    reason: "started"
  });
  const ui = render(<GpsLossDiagnostics diagnostics={diagnostics} />);
  fireEvent.change(ui.getByLabelText(/Loss window/), {target: {value: "1000"}});
  expect(diagnostics.intervalMs).toBe(1000);
  expect(ui.getByText(/Export latest loss/)).toHaveProperty("disabled", true);
});
