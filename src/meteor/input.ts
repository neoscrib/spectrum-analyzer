import type {IqFormat} from "./model";

/** Format tags shared by the AIS, GOES and GPS WASM entry points. */
export const iqFormatCode = (format: IqFormat): 0 | 1 | 2 => {
  switch (format) {
    case "cu8":
      return 0;
    case "cs16":
      return 1;
    case "cf32":
      return 2;
  }
};
export const iqStride = (format: IqFormat): 2 | 4 | 8 => {
  if (format === "cu8") {
    return 2;
  }
  if (format === "cs16") {
    return 4;
  }
  return 8;
};
export const iqValue = (
  view: DataView,
  n: number,
  format: IqFormat
): number => {
  if (format === "cu8") {
    return (view.getUint8(n) - 127.5) / 128;
  }
  if (format === "cs16") {
    return view.getInt16(n * 2, true) / 32768;
  }
  return view.getFloat32(n * 4, true);
};
