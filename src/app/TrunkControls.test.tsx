// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {selectDecoder} from "../decoder-settings";

import {TrunkControls} from "./TrunkControls";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("saves auto-center changes to the selected P25 site and receiver", () => {
  const ui = mountAnalyzer(<TrunkControls />);
  const {model} = ui;
  act(() => model().hardware.setSettings(selectDecoder(defaults, "p25")));
  fireEvent.click(ui.getByLabelText("Auto-center active talkgroups"));
  expect(model().p25.p25Config.autoCenter).toBe(false);
  expect(model().hardware.settings.p25AutoCenter).toBe(false);
});
