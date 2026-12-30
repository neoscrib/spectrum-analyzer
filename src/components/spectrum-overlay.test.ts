import {expect, it, vi} from "vitest";
import {defaults} from "../model";
import {drawChannel} from "./spectrum-overlay";
import {spectrumLayout} from "./spectrum-layout";

it("only shades a selected decoder and uses the same frequency scale as the spectrum", () => {
  const fillRect = vi.fn<CanvasRenderingContext2D["fillRect"]>();
  const ctx = {
    fillRect,
    fillStyle: "",
    strokeStyle: "",
    beginPath: () => {},
    stroke: () => {},
    moveTo: () => {},
    lineTo: () => {},
    setLineDash: () => {}
  };
  const layout = spectrumLayout(900, 550, 1, -100, defaults);
  drawChannel(ctx, layout, {...defaults, decoder: "none"});
  expect(fillRect).not.toHaveBeenCalled();
  drawChannel(ctx, layout, defaults);
  const [x, , width] = fillRect.mock.calls[0]!;
  expect(x + width / 2).toBeCloseTo(layout.xFor(defaults.channel));
  expect(width).toBeCloseTo((layout.w * defaults.bandwidth) / defaults.span);
});
