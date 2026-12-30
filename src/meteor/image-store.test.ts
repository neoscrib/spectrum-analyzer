import {expect, it} from "vitest";
import {MeteorImageStore} from "./image-store";
import {decoderTransfers} from "../dsp/decoder-events";

it("keeps overlapping patches, black holes and ownership without reallocating every strip", () => {
  const store = new MeteorImageStore();
  const a = store.merge({
    apid: 64,
    width: 1568,
    height: 8,
    startRow: 0,
    pixels: new Uint8Array(1568 * 8).fill(90)
  });
  const b = store.merge({
    apid: 64,
    width: 1568,
    height: 24,
    startRow: 16,
    pixels: new Uint8Array(1568 * 8).fill(120)
  });
  expect(a.pixels.buffer).toBe(b.pixels.buffer);
  expect(b.pixels[0]).toBe(90);
  expect(b.pixels[1568 * 8]).toBe(0);
  expect(b.pixels[1568 * 16]).toBe(120);
  expect(() => store.merge({...b, apid: 70})).toThrow(/Invalid/);
  expect(() => store.merge({...b, height: 100000})).toThrow(/Invalid/);
  const events = [
    {type: "image" as const, protocol: "meteor" as const, image: b}
  ];
  expect(decoderTransfers(events)).toEqual([b.pixels.buffer]);
  store.clear();
  expect(store.images()).toEqual([]);
});
