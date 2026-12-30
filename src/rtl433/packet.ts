import {own} from "../own.ts";
import type {Rtl433Raw, Rtl433RawRow} from "./model";

export interface FieldSpan {
  row: number;
  start: number;
  length: number;
}
export interface PacketField {
  description: string;
  spans: FieldSpan[];
}
export type PacketFields = Record<string, PacketField>;

/** Bound owned sidecars separately from the unchanged upstream JSON object. */
export const readRaw = (value: unknown): Rtl433Raw | undefined => {
  const raw = value as Rtl433Raw | undefined;
  if (
    !raw ||
    raw.version !== 1 ||
    !Number.isInteger(raw.protocol) ||
    raw.protocol < 1 ||
    raw.protocol > 1000 ||
    !Number.isInteger(raw.totalRows) ||
    raw.totalRows < 0 ||
    raw.totalRows > 65535 ||
    typeof raw.truncated !== "boolean" ||
    !Array.isArray(raw.rows) ||
    raw.rows.length > 50
  ) {
    return;
  }
  let bytes = 0;
  const seen = new Set<number>();
  for (const row of raw.rows) {
    if (
      !row ||
      !Number.isInteger(row.index) ||
      row.index < 0 ||
      row.index >= raw.totalRows ||
      seen.has(row.index) ||
      !Number.isInteger(row.bits) ||
      row.bits < 0 ||
      row.bits > 51200 ||
      !Number.isInteger(row.sourceBits) ||
      row.sourceBits < row.bits ||
      row.sourceBits > 51200 ||
      typeof row.hex !== "string" ||
      row.hex.length !== Math.ceil(row.bits / 8) * 2 ||
      !/^[\da-f]*$/i.test(row.hex)
    ) {
      return;
    }
    seen.add(row.index);
    bytes += row.hex.length / 2;
  }
  if (bytes > 8192) {
    return;
  }
  return {
    ...raw,
    rows: raw.rows.map((row) => ({...row, hex: row.hex.toUpperCase()}))
  };
};

export const rowBytes = (row: Rtl433RawRow): Uint8Array => {
  return Uint8Array.from(row.hex.match(/../g) ?? [], (hex) =>
    parseInt(hex, 16)
  );
};
const signed = (value: number, width: number) => {
  return value & (2 ** (width - 1)) ? value - 2 ** width : value;
};
const matches = (
  data: Record<string, unknown>,
  expected: Record<string, number>
) => {
  return Object.entries(expected).every(([key, value]) => {
    const actual = own(data, key);
    return (
      actual === undefined ||
      (typeof actual === "number" && Math.abs(actual - value) < 0.0001)
    );
  });
};
const add = (
  fields: PacketFields,
  data: Record<string, unknown>,
  row: number,
  key: string,
  start: number,
  length: number,
  description: string
) => {
  if (own(data, key) === undefined) {
    return;
  }
  let field = own(fields, key);
  if (!field) {
    field = {description, spans: []};
    Object.assign(fields, {[key]: field});
  }
  field.spans.push({row, start, length});
};

// Layouts verified against the bundled rtl_433 25.12 devices/nexus.c and
// devices/simplisafe_gen3.c. Never infer offsets by searching for output values:
// scaled numbers, flags and repeated bytes would give misleading matches.
const nexus = (data: Record<string, unknown>, raw: Rtl433Raw): PacketFields => {
  const fields: PacketFields = {};
  const sauna = data.model === "Nexus-Sauna";
  for (const row of raw.rows) {
    if (row.bits < 36 || row.sourceBits > 37) {
      continue;
    }
    const b = rowBytes(row);
    const channel = ((b[1]! >> 4) & 3) + 1;
    const humidity = ((b[3]! & 15) << 4) | (b[4]! >> 4);
    if (
      sauna
        ? (b[1]! & 15) !== 15 || channel !== 4 || b[4]! >> 4 !== 1
        : b[3]! >> 4 !== 15 || channel === 4
    ) {
      continue;
    }
    if (!sauna && (data.model === "Nexus-T") !== (humidity === 0)) {
      continue;
    }
    if (
      !matches(data, {
        id: b[0]!,
        channel,
        battery_ok: (b[1]! >> 7) & 1,
        test: (b[1]! >> 6) & 1,
        temperature_C: sauna
          ? signed((b[2]! << 8) | b[3]!, 16) / 10
          : signed(((b[1]! & 15) << 8) | b[2]!, 12) / 10,
        ...(!sauna ? {humidity} : {})
      })
    ) {
      continue;
    }
    add(fields, data, row.index, "id", 0, 8, "8-bit sensor ID");
    add(
      fields,
      data,
      row.index,
      "battery_ok",
      8,
      1,
      "Battery flag: 1 = OK, 0 = low"
    );
    add(fields, data, row.index, "test", 9, 1, "Test mode flag");
    add(fields, data, row.index, "channel", 10, 2, "2-bit channel index + 1");
    add(
      fields,
      data,
      row.index,
      "temperature_C",
      sauna ? 16 : 12,
      sauna ? 16 : 12,
      `Signed ${sauna ? 16 : 12}-bit temperature × 0.1 °C`
    );
    if (!sauna) {
      add(
        fields,
        data,
        row.index,
        "humidity",
        28,
        8,
        "8-bit relative humidity (%)"
      );
    }
  }
  return fields;
};
const bit = (bytes: Uint8Array, position: number) => {
  return (bytes[position >> 3]! >> (7 - (position & 7))) & 1;
};
const word = (bytes: Uint8Array, start: number, length: number) => {
  let value = 0;
  for (let i = 0; i < length; i++) {
    value = value * 2 + bit(bytes, start + i);
  }
  return value;
};
const crc16 = (bytes: Uint8Array) => {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x8005 : 0)) & 0xffff;
    }
  }
  return crc;
};
const simplisafe = (
  data: Record<string, unknown>,
  raw: Rtl433Raw
): PacketFields => {
  const fields: PacketFields = {};
  // The upstream decoder searches row 0 only. Preserve the bit offset: the
  // packet can begin between bytes after the FSK demodulator's sync search.
  const row = raw.rows.find((row) => row.index === 0);
  if (!row) {
    return fields;
  }
  const bytes = rowBytes(row);
  let sync = -1;
  for (let i = 0; i + 32 <= row.bits; i++) {
    if (word(bytes, i, 32) === 0x930b51de) {
      sync = i;
      break;
    }
  }
  if (sync < 0) {
    return fields;
  }
  const start = sync + 32;
  const length = word(bytes, start, 8);
  if (![21, 22, 24].includes(length) || start + (length + 3) * 8 > row.bits) {
    return fields;
  }
  const frame = Uint8Array.from({length: length + 3}, (_, i) =>
    word(bytes, start + i * 8, 8)
  );
  const u32 = (at: number) =>
    frame.at(at)! * 2 ** 24 +
    (frame[at + 1]! << 16) +
    (frame[at + 2]! << 8) +
    frame[at + 3]!;
  const encrypted = Array.from(frame.subarray(13, length + 1), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
  if (
    crc16(frame) ||
    Number(data.id) >>> 0 !== u32(2) ||
    Number(data.cmac) >>> 0 !== u32(9) ||
    data.msg_type !== frame[1] ||
    data.ctr !== frame[6]! + (frame[7]! << 8) + (frame[8]! << 16) ||
    String(data.encr).toLowerCase() !== encrypted
  ) {
    return fields;
  }
  add(fields, data, 0, "msg_type", start + 8, 8, "8-bit message type");
  add(
    fields,
    data,
    0,
    "id",
    start + 16,
    32,
    "32-bit device ID, most significant byte first"
  );
  add(
    fields,
    data,
    0,
    "ctr",
    start + 48,
    24,
    "24-bit counter, least significant byte first"
  );
  add(
    fields,
    data,
    0,
    "cmac",
    start + 72,
    32,
    "32-bit CMAC tag; authenticity is not verified"
  );
  add(
    fields,
    data,
    0,
    "encr",
    start + 104,
    (length - 12) * 8,
    "Opaque encrypted payload; not decrypted"
  );
  add(
    fields,
    data,
    0,
    "mic",
    start + (length + 1) * 8,
    16,
    "CRC-16 check bytes; the decoder validated the CRC"
  );
  return fields;
};
export const packetFields = (
  data: Record<string, unknown>,
  raw?: Rtl433Raw
): PacketFields => {
  if (!raw || (data.protocol !== undefined && data.protocol !== raw.protocol)) {
    return {};
  }
  switch (data.model) {
    case "Nexus-T":
    case "Nexus-TH":
    case "Nexus-Sauna":
      return nexus(data, raw);
    case "SimpliSafe-Gen3":
      return simplisafe(data, raw);
    default:
      return {};
  }
};

/** Mask in the source byte, where bit zero is the byte's most significant bit. */
export const byteMask = (
  field: PacketField,
  row: number,
  byte: number
): number => {
  let mask = 0;
  for (const span of field.spans) {
    if (span.row !== row) {
      continue;
    }
    for (
      let at = Math.max(span.start, byte * 8);
      at < Math.min(span.start + span.length, (byte + 1) * 8);
      at++
    ) {
      mask |= 1 << (7 - (at & 7));
    }
  }
  return mask;
};
export const groupRows = (
  raw: Rtl433Raw
): {row: Rtl433RawRow; indexes: number[]}[] => {
  const groups = new Map<string, {row: Rtl433RawRow; indexes: number[]}>();
  for (const row of raw.rows) {
    const key = `${row.bits}:${row.sourceBits}:${row.hex}`;
    const group = groups.get(key);
    if (group) {
      group.indexes.push(row.index);
    } else {
      groups.set(key, {row, indexes: [row.index]});
    }
  }
  return [...groups.values()];
};
