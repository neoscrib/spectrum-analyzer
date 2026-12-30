import {required} from "../required.ts";
import {expect, it} from "vitest";
import type {Rtl433Raw} from "./model";
import {byteMask, groupRows, packetFields, readRaw} from "./packet";

const nexusData = {
  protocol: 19,
  model: "Nexus-TH",
  id: 66,
  channel: 1,
  battery_ok: 1,
  temperature_C: 21.5,
  humidity: 56
};
const nexusRaw: Rtl433Raw = {
  version: 1,
  protocol: 19,
  totalRows: 3,
  truncated: false,
  rows: [
    {index: 0, bits: 36, sourceBits: 36, hex: "4280D7F380"},
    {index: 1, bits: 36, sourceBits: 36, hex: "4380D7F380"},
    {index: 2, bits: 36, sourceBits: 36, hex: "4280D7F380"}
  ]
};
it("maps only the matching Nexus repetitions, including flags, shared nibbles and the partial last byte", () => {
  const fields = packetFields(nexusData, nexusRaw);
  expect(required(fields.id).spans.map((span) => span.row)).toEqual([0, 2]);
  expect(byteMask(required(fields.id), 1, 0)).toBe(0);
  expect(byteMask(required(fields.battery_ok), 0, 1)).toBe(0x80);
  expect(byteMask(required(fields.channel), 0, 1)).toBe(0x30);
  expect(byteMask(required(fields.temperature_C), 0, 1)).toBe(0x0f);
  expect(byteMask(required(fields.temperature_C), 0, 2)).toBe(0xff);
  expect(byteMask(required(fields.humidity), 0, 3)).toBe(0x0f);
  expect(byteMask(required(fields.humidity), 0, 4)).toBe(0xf0);
  expect(fields.model).toBeUndefined();
  expect(fields.protocol).toBeUndefined();
  expect(groupRows(nexusRaw).map((group) => group.indexes)).toEqual([
    [0, 2],
    [1]
  ]);
});
it("verifies scaled signed temperatures instead of searching for their decimal text", () => {
  const raw = {
    ...nexusRaw,
    totalRows: 1,
    rows: [{index: 0, bits: 36, sourceBits: 36, hex: "428F85F380"}]
  };
  expect(
    required(
      packetFields({...nexusData, temperature_C: -12.3}, raw).temperature_C
    ).spans[0]
  ).toEqual({row: 0, start: 12, length: 12});
  expect(packetFields(nexusData, raw)).toEqual({});
});
const crc16 = (bytes: number[]) => {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x8005 : 0)) & 0xffff;
    }
  }
  return crc;
};
const gen3 = (length: number, prefix: string) => {
  const encrypted = Array.from({length: length - 12}, (_, i) => 0xa0 + i);
  const payload = [
    length,
    2,
    0x89,
    0xab,
    0xcd,
    0xef,
    0x56,
    0x34,
    0x12,
    0xfe,
    0xdc,
    0xba,
    0x98,
    ...encrypted
  ];
  const crc = crc16(payload);
  const bits =
    prefix +
    [0xaa, 0x93, 0x0b, 0x51, 0xde, ...payload, crc >> 8, crc & 255]
      .map((b) => b.toString(2).padStart(8, "0"))
      .join("");
  const padded = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
  const hex = padded
    .match(/.{8}/g)!
    .map((b) => parseInt(b, 2).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  const raw: Rtl433Raw = {
    version: 1,
    protocol: 209,
    totalRows: 1,
    truncated: false,
    rows: [{index: 0, bits: bits.length, sourceBits: bits.length, hex}]
  };
  const data = {
    protocol: 209,
    model: "SimpliSafe-Gen3",
    id: 0x89abcdef | 0,
    msg_type: 2,
    ctr: 0x123456,
    cmac: 0xfedcba98 | 0,
    encr: encrypted.map((b) => b.toString(16)).join(""),
    mic: "CRC",
    rssi: -23
  };
  return {raw, data, start: prefix.length + 40};
};
it.each([21, 22, 24])(
  "maps all SimpliSafe Gen 3 fields with length %i and a non-byte-aligned sync",
  (length) => {
    const {raw, data, start} = gen3(length, "101");
    const fields = packetFields(data, raw);
    expect(Object.keys(fields).sort()).toEqual([
      "cmac",
      "ctr",
      "encr",
      "id",
      "mic",
      "msg_type"
    ]);
    expect(required(fields.ctr).spans).toEqual([
      {row: 0, start: start + 48, length: 24}
    ]);
    expect(required(fields.encr).spans).toEqual([
      {row: 0, start: start + 104, length: (length - 12) * 8}
    ]);
    expect(required(fields.mic).spans).toEqual([
      {row: 0, start: start + (length + 1) * 8, length: 16}
    ]);
    expect(byteMask(required(fields.id), 0, 7)).toBe(0x1f);
    expect(byteMask(required(fields.id), 0, 11)).toBe(0xe0);
    expect(fields.rssi).toBeUndefined();
    expect(fields.model).toBeUndefined();
  }
);
it("does not map unrelated, incomplete or corrupt packets even when their bytes contain the decoded values", () => {
  const {raw, data} = gen3(22, "");
  expect(packetFields({...data, model: "Unknown"}, raw)).toEqual({});
  expect(packetFields({...data, id: 42}, raw)).toEqual({});
  expect(packetFields({...data, protocol: 19}, raw)).toEqual({});
  expect(
    packetFields(data, {
      ...raw,
      rows: [
        {
          ...required(raw.rows[0]),
          bits: 128,
          sourceBits: required(raw.rows[0]).bits,
          hex: required(raw.rows[0]).hex.slice(0, 32)
        }
      ],
      truncated: true
    })
  ).toEqual({});
  const corrupt = {
    ...required(raw.rows[0]),
    hex:
      required(raw.rows[0]).hex.slice(0, -2) +
      (parseInt(required(raw.rows[0]).hex.slice(-2), 16) ^ 1)
        .toString(16)
        .padStart(2, "0")
  };
  expect(packetFields(data, {...raw, rows: [corrupt]})).toEqual({});
});
it("bounds sidecars and preserves partial bit counts independently of hex padding", () => {
  expect(readRaw(nexusRaw)).toEqual(nexusRaw);
  expect(
    readRaw({...nexusRaw, rows: [nexusRaw.rows[0], nexusRaw.rows[0]]})
  ).toBeUndefined();
  expect(
    readRaw({...nexusRaw, rows: [{...nexusRaw.rows[0], hex: "ZZ"}]})
  ).toBeUndefined();
  expect(
    readRaw({...nexusRaw, rows: [{...nexusRaw.rows[0], sourceBits: 32}]})
  ).toBeUndefined();
  expect(
    readRaw({
      ...nexusRaw,
      rows: [
        {
          ...nexusRaw.rows[0],
          hex: "ff".repeat(6400),
          bits: 51200,
          sourceBits: 51200
        },
        {index: 1, hex: "ff".repeat(2000), bits: 16000, sourceBits: 16000}
      ]
    })
  ).toBeUndefined();
});
