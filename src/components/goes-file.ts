import type {GoesFile} from "../goes/model";
import {graphicType} from "../goes/products";

export const fileBlob = (f: GoesFile): Blob => {
  return new Blob([f.data.slice()], {
    type: graphicType(f.data) ?? "application/octet-stream"
  });
};
