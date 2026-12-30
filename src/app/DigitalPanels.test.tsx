// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";
import {selectDecoder} from "../decoder-settings";

import {DigitalPanels} from "./DigitalPanels";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("mounts GPS controls only while GPS is selected", async () => {
  const ui = mountAnalyzer(<DigitalPanels />);
  const {model} = ui;
  expect(ui.queryByLabelText("GPS reception")).toBeNull();
  act(() => model().hardware.setSettings(selectDecoder(defaults, "gps")));
  expect(await ui.findByLabelText("GPS reception")).toBeTruthy();
  act(() => model().hardware.setSettings(defaults));
  expect(ui.queryByLabelText("GPS reception")).toBeNull();
});
