// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";

import {Spectrum} from "./Spectrum";

it("steps the decoder frequency by 10 kHz or 100 kHz with Shift", () => {
  const onChannel = vi.fn<(hz: number) => void>();
  const ui = render(
    <Spectrum
      data={{current: null}}
      settings={defaults}
      source="test"
      floor={-100}
      frozen={false}
      peakHold={false}
      onFreeze={() => {}}
      onReset={() => {}}
      onChannel={onChannel}
    />
  );
  const canvas = ui.getByLabelText("Decoder frequency on spectrum");
  fireEvent.keyDown(canvas, {key: "ArrowRight"});
  fireEvent.keyDown(canvas, {key: "ArrowLeft", shiftKey: true});
  expect(onChannel.mock.calls).toEqual([
    [defaults.channel + 10000],
    [defaults.channel - 100000]
  ]);
  ui.unmount();
});
