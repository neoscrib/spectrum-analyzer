// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {capture, pwm} from "../ook/model.fixture";
import {interpretBurstWithTiming, formatOokDump} from "../ook/model";
import {OokBitDump} from "./OokBitDump";

it("selects only the captured bits of a partial final byte", () => {
  const data = interpretBurstWithTiming(
    {...capture, durations: [500, 500, 1000]},
    pwm
  );
  const inspect = vi.fn<() => void>();
  const ui = render(
    <OokBitDump
      data={data}
      dump={formatOokDump(data.bits)}
      hover={null}
      onInspect={inspect}
    />
  );
  fireEvent.focus(ui.getByLabelText(/bits 1–2/));
  expect(inspect).toHaveBeenCalledWith({firstBit: 0, endBit: 2});
});
