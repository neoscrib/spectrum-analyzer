// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {GoesImagery} from "./GoesImagery";
import type {Scan} from "../goes/archive";

it("keeps missing rows transparent and distinguishes complete scans", () => {
  const rows = new Map([[1, Uint8Array.of(1, 2)]]);
  const scan: Scan = {
    name: "IR.lrit",
    key: "first",
    vc: 1,
    product: 3,
    width: 2,
    height: 2,
    rows,
    first: 1,
    end: 2,
    seconds: 1
  };
  const data = new Uint8ClampedArray(16);
  const ctx = {
    createImageData: () => ({height: 2, data}),
    putImageData: vi.fn<CanvasRenderingContext2D["putImageData"]>()
  };
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => ctx
  });
  const ui = render(<GoesImagery mode="cpu" scans={[scan]} />);
  expect([...data]).toEqual([
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 255, 2, 2, 2, 255
  ]);
  expect(ui.getByText(/Partial image/)).toBeTruthy();
  const complete = {
    ...scan,
    first: 0,
    rows: new Map(rows).set(0, Uint8Array.of(3, 4))
  };
  ui.rerender(<GoesImagery mode="cpu" scans={[complete]} />);
  expect(ui.queryByText(/Partial image/)).toBeNull();
  expect(Array.from(data.subarray(0, 4))).toEqual([3, 3, 3, 255]);
});
