// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";
import {defaults} from "../model";
import {selectDecoder} from "../decoder-settings";

import {ChannelFields} from "./ChannelFields";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("switches the frequency field to six decimal places for P25", () => {
  const ui = mountAnalyzer(<ChannelFields />);
  const {model} = ui;
  expect(ui.getByLabelText("Decoder frequency").getAttribute("step")).toBe(
    "0.0001"
  );
  act(() => model().hardware.setSettings(selectDecoder(defaults, "p25")));
  expect(ui.getByLabelText("Control frequency").getAttribute("step")).toBe(
    "0.000001"
  );
});

it.each(["nxdn", "dmr"] as const)(
  "keeps a file's precise %s channels separate from live tuning",
  async (decoder) => {
    const ui = mountAnalyzer(<ChannelFields />);
    const {model} = ui;
    const live = {
      ...selectDecoder(defaults, decoder),
      nxdn: {channels: [100118750], ran: 6},
      dmr: {...defaults.dmr, channels: [100112500]}
    };
    act(() => model().hardware.setSettings(live));
    const settings = {
      ...live,
      center: 438400000,
      channel: 438506250,
      nxdn: {channels: [], ran: 12},
      dmr: {...defaults.dmr, channels: [438800000]}
    };
    const file = new File([new Uint8Array(1024)], "file.cu8");
    vi.spyOn(model().hardware.radio, "replay").mockResolvedValue();
    await act(() =>
      model().replayActions.startIqReplay({
        settings,
        file,
        source: {
          sampleRate: 2400000,
          format: "cu8",
          center: settings.center,
          offset: 0,
          length: file.size,
          referenceTime: undefined
        }
      })
    );
    const field = ui.getByLabelText("Decoder frequency");
    expect(field.getAttribute("value")).toBe("438.50625");
    expect(field.hasAttribute("readonly")).toBe(true);
    expect(model().hardware.settings).toEqual(live);
    expect(model().display.displaySettings.nxdn?.ran).toBe(12);
    expect(model().display.displaySettings.dmr.channels).toEqual([438800000]);
    act(() => model().hardware.setSource("idle"));
    expect(field.hasAttribute("readonly")).toBe(false);
  }
);
