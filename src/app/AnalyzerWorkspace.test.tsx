// @vitest-environment jsdom
import {it, expect} from "vitest";
import {fireEvent, within} from "@testing-library/react";

import {AnalyzerWorkspace} from "./AnalyzerWorkspace";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("preserves the selected decoder and receiver when the operator hides the RF spectrum", () => {
  const ui = mountAnalyzer(<AnalyzerWorkspace />);
  const {model} = ui;
  const {radio} = model().hardware;
  fireEvent.click(ui.getByLabelText("Show spectrum & waterfall"));
  expect(model().hardware.radio).toBe(radio);
  const rail = within(ui.getByRole("complementary", {name: "Radio controls"}));
  expect(rail.getByLabelText("Decoder")).toBeTruthy();
  expect(rail.getByLabelText("CENTER FREQUENCY")).toBeTruthy();
  expect(rail.getByRole("region", {name: "Recording"})).toBeTruthy();
  const work = within(ui.getByRole("main"));
  expect(work.getByRole("button", {name: "Play audio"})).toBeTruthy();
  expect(
    work.queryByRole("slider", {name: "Decoder frequency on spectrum"})
  ).toBeNull();
});

it("limits alerts, playback and speech to compatible decoders and preserves session options", async () => {
  const ui = mountAnalyzer(<AnalyzerWorkspace />);
  const select = ui.getByLabelText("Decoder");
  const switchTo = (value: string) =>
    fireEvent.change(select, {target: {value}});
  const panel = (name: string) => ui.queryByRole("button", {name});
  const alerts = "EAS / SAME";
  const speech = "Local transcription";
  const audio = () => ui.queryByRole("region", {name: "Audio output"});
  const toggle = await ui.findByRole("button", {name: alerts});
  await ui.findByRole("button", {name: speech});
  fireEvent.click(toggle);
  switchTo("ook");
  expect(panel(alerts)).toBeNull();
  expect(audio()).toBeNull();
  expect(panel(speech)).toBeNull();
  switchTo("dmr");
  expect(panel(alerts)).toBeNull();
  expect(audio()).toBeTruthy();
  expect(panel(speech)).toBeNull();
  switchTo("nxdn");
  expect(panel(alerts)).toBeNull();
  expect(audio()).toBeTruthy();
  expect(panel(speech)).toBeTruthy();
  switchTo("wwv");
  expect(panel(alerts)).toBeNull();
  expect(panel(speech)).toBeTruthy();
  switchTo("am");
  expect(panel(alerts)?.getAttribute("aria-expanded")).toBe("true");
  expect(panel("Multiplex spectrum")).toBeNull();
  expect(panel("RDS / RBDS")).toBeNull();
});
