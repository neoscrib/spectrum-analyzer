import type {Inspection} from "./ook-inspection";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {capture, pwm} from "../ook/model.fixture";
import {interpretBurstWithTiming} from "../ook/model";
import {OokPulsePlot} from "./OokPulsePlot";

it("shows a measured low interval without losing its PWM bit number", () => {
  const data = interpretBurstWithTiming(capture, pwm);
  const ui = render(
    <OokPulsePlot
      data={data}
      hover={{firstBit: 1, endBit: 2, interval: 3}}
      onInspect={vi.fn<(selection: Inspection | null) => void>()}
      showBytes
    />
  );
  expect(ui.getByRole("tooltip").textContent).toMatch(
    /Low gap · 500 µs · Bit 2 = 0/
  );
  expect(ui.getByTestId("ook-measured-interval")).toBeTruthy();
});
