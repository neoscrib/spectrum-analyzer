// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";
import {selectDecoder} from "../decoder-settings";

import {MeteorDecoder} from "./MeteorDecoder";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("loads the LRPT view when selected and removes it on switching away", async () => {
  const ui = mountAnalyzer(<MeteorDecoder />);
  const {model} = ui;
  act(() => model().hardware.setSettings(selectDecoder(defaults, "meteor")));
  expect(
    await ui.findByRole("region", {name: "Meteor-M decoder"})
  ).toBeTruthy();
  act(() => model().hardware.setSettings(defaults));
  expect(ui.queryByRole("region", {name: "Meteor-M decoder"})).toBeNull();
});
