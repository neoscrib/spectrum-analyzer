// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import {Spectrum} from "./Spectrum";
// exercises "./useSpectrumPlot" through a mounted canvas

it("cancels pending frames when the spectrum is removed", () => {
  const cancel = vi.spyOn(window, "cancelAnimationFrame");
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
      onChannel={() => {}}
    />
  );
  ui.unmount();
  expect(cancel).toHaveBeenCalled();
  cancel.mockRestore();
});
