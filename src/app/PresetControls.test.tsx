// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";
import {selectDecoder} from "../decoder-settings";

import {PresetControls} from "./PresetControls";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("limits the frequency bank to narrowband FM", async () => {
  const ui = mountAnalyzer(<PresetControls />);
  const {model} = ui;
  expect(ui.queryByText("FREQUENCY BANKS")).toBeNull();
  act(() => model().hardware.setSettings(selectDecoder(defaults, "nfm")));
  expect(await ui.findByText("FREQUENCY BANKS")).toBeTruthy();
});
