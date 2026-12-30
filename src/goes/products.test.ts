import "./goes.fixture";
import {deflateRawSync, crc32} from "node:zlib";
import {expect, it} from "vitest";
import * as native from "../wasm/goes";
import {payload, Session} from "./products";

it("decodes a reference libsz Rice scanline, strips padding and keeps missing rows empty", () => {
  // libaec 1.1.5 SZ_BufftoBuffCompress, options=177, bpp=8, ppb=32, pps=37.
  const packed = Uint8Array.from(
    Buffer.from("601fc7f8ff1fed552d552d552d551000524fffffff", "hex")
  );
  const expected = Uint8Array.from({length: 37}, (_, i) => i % 8);
  expect(native.rice_line(packed, 37, 32, 177)).toEqual(expected);
  expect(native.rice_line(packed.subarray(0, 3), 37, 32, 177).length).toBe(0);
  const f = new Session(2, 22, 0, native, () => {});
  f.append(
    Uint8Array.of(
      0,
      0,
      16,
      0,
      0,
      0,
      0,
      32,
      0,
      0,
      0,
      0,
      0,
      0,
      3,
      120,
      1,
      0,
      9,
      8,
      0,
      37,
      0,
      3,
      1,
      131,
      0,
      7,
      0,
      177,
      32,
      1
    ),
    0,
    0
  );
  expect(f.append(packed, 0, 1)?.pixels).toEqual(expected);
  expect(f.append(packed, 1, 2)?.y).toBe(2);
  expect(() => f.finish(3)).toThrow(/Incomplete/);
});

it("reads EMWIN ZIP data descriptors with a verified central directory and falls back on bad CRC or oversized claims", () => {
  const info = {name: "test.lrit", product: 9, seconds: 0, vc: 22};
  const body = Buffer.from("FORECAST TEST");
  const packed = deflateRawSync(body);
  const name = Buffer.from("forecast.TXT");
  const c = 30 + name.length + packed.length + 16;
  const end = c + 46 + name.length;
  const zip = Buffer.alloc(end + 22);
  zip.writeUInt32LE(0x04034b50, 0);
  zip[6] = 8;
  zip[8] = 8;
  zip[26] = name.length;
  name.copy(zip, 30);
  packed.copy(zip, 30 + name.length);
  zip.writeUInt32LE(0x02014b50, c);
  zip[c + 8] = 8;
  zip[c + 10] = 8;
  zip.writeUInt32LE(crc32(body), c + 16);
  zip[c + 20] = packed.length;
  zip[c + 24] = body.length;
  zip[c + 28] = name.length;
  name.copy(zip, c + 46);
  zip.writeUInt32LE(0x06054b50, end);
  zip[end + 10] = 1;
  zip.writeUInt32LE(c, end + 16);
  const result = () => payload(info, 2, zip, true, native);
  expect(result().name).toBe("forecast.TXT");
  expect(Buffer.from(result().data).equals(body)).toBe(true);
  zip[c + 16]! ^= 1;
  expect(result().kind).toBe("ZIP");
  zip.writeUInt32LE(0xffffffff, c + 24);
  expect(result().kind).toBe("ZIP");
});
