import {vi} from "vitest";
import type {ChannelImage} from "../meteor/model";

export const strip: ChannelImage = {
  apid: 64,
  width: 2,
  height: 1,
  startRow: 0,
  pixels: Uint8Array.of(45, 200)
};
export const context = {
  beginPath: (): void => {},
  moveTo: (): void => {},
  lineTo: (): void => {},
  fill: (): void => {},
  stroke: (): void => {},
  fillRect: (): void => {},
  drawImage: (): void => {},
  arc: vi.fn<CanvasRenderingContext2D["arc"]>(),
  createImageData: (
    width: number,
    height: number
  ): Pick<ImageData, "data" | "width" | "height"> => ({
    data: new Uint8ClampedArray(width * height * 4),
    height,
    width
  }),
  putImageData: vi.fn<CanvasRenderingContext2D["putImageData"]>()
};
Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
  value: () => context,
  configurable: true
});
