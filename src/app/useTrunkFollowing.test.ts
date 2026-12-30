// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("applies the same listen policy to audio and the decoder", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {radio, audio} = model().hardware;
  const decoder = vi.spyOn(radio, "setP25Policy");
  const player = vi.spyOn(audio, "setP25Policy");
  act(() =>
    model().p25.setP25Config((current) => ({
      ...current,
      defaultListen: !current.defaultListen
    }))
  );
  expect(decoder).toHaveBeenCalledWith(model().p25.p25Config);
  expect(player.mock.calls).toEqual(decoder.mock.calls);
});
