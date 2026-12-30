// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {GoesConstellation} from "./GoesConstellation";

it("plots complete I/Q pairs around the axes and ignores a dangling sample", () => {
  const fillRect = vi.fn<CanvasRenderingContext2D["fillRect"]>();
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => ({
      fillRect,
      clearRect: vi.fn<CanvasRenderingContext2D["fillRect"]>()
    })
  });
  const ui = render(
    <GoesConstellation points={Float32Array.of(-1, 0, 1, 0, 1)} />
  );
  expect(ui.getByLabelText("BPSK constellation")).toBeTruthy();
  expect(fillRect.mock.calls.slice(2)).toEqual([
    [66, 60, 2, 2],
    [174, 60, 2, 2]
  ]);
});
