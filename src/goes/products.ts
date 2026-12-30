import type {GoesFile, Product, Strip} from "./model";

const decoder = new TextDecoder();
const MAX_FILE = 8 * 1024 * 1024;
export const MAX_PIXELS = 32 * 1024 * 1024;
export const u16 = (b: Uint8Array, i: number): number => {
  return b.at(i)! * 256 + b[i + 1]!;
};
const nameOf = (bytes: Uint8Array) =>
  decoder
    .decode(bytes)
    .replace(/[^a-zA-Z0-9_.+-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 200);

export interface Codecs {
  rice_line(
    input: Uint8Array,
    width: number,
    block: number,
    flags: number
  ): Uint8Array;
  inflate_emwin(input: Uint8Array, size: number): Uint8Array;
}
interface Header {
  name: string;
  type: number;
  product: number;
  bytes: number;
  zip: boolean;
  image?: {
    width: number;
    rows: number;
    height: number;
    y: number;
    id: number;
    block: number;
    flags: number;
  };
}
const header = (b: Uint8Array): Header => {
  const reader = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const bytes = Math.ceil(Number(reader.getBigUint64(8)) / 8);
  if (
    b[0] !== 0 ||
    u16(b, 1) !== 16 ||
    bytes > (b[3] === 0 ? MAX_PIXELS : MAX_FILE)
  ) {
    throw Error("Invalid primary header");
  }
  const h: Header = {name: "", type: b[3]!, product: 0, bytes, zip: false};
  const records = new Map<number, Uint8Array>();
  for (let i = 16; i < b.length;) {
    const size = u16(b, i + 1);
    if (!Number.isFinite(size) || size < 3 || size > b.length - i) {
      throw Error("Invalid secondary header");
    }
    records.set(b.at(i)!, b.subarray(i + 3, i + size));
    i += size;
  }
  const name = records.get(4);
  const noaa = records.get(129);
  if (name) {
    h.name = nameOf(name);
  }
  if (noaa && noaa.length >= 11) {
    h.product = u16(noaa, 4);
    h.zip = noaa[10] === 10;
  }
  const info = records.get(1);
  const segment = records.get(128);
  const rice = records.get(131);
  if (h.type === 0 && info?.length === 6 && info[0] === 8 && info[5]! <= 1) {
    const width = u16(info, 1);
    const rows = u16(info, 3);
    const height = segment ? u16(segment, 12) : rows;
    const y = segment ? u16(segment, 6) : 0;
    if (
      !width ||
      !rows ||
      !height ||
      width > 16384 ||
      height > 16384 ||
      width * height > MAX_PIXELS ||
      y + rows > height ||
      width * rows !== bytes ||
      (segment &&
        (segment.length < 14 ||
          u16(segment, 4) !== 0 ||
          u16(segment, 10) !== width))
    ) {
      throw Error("Invalid HRIT image geometry");
    }
    if (info[5] && (!rice || !rice[2] || rice[3] !== 1)) {
      throw Error("Unsupported Rice record");
    }
    h.image = {
      width,
      rows,
      height,
      y,
      id: segment ? u16(segment, 0) : 0,
      block: info[5] ? rice![2]! : 0,
      flags: rice ? u16(rice, 0) : 0
    };
  }
  return h;
};

const crc32 = (data: Uint8Array) => {
  let v = -1;
  for (const b of data) {
    v ^= b;
    for (let k = 0; k < 8; k++) {
      v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
    }
  }
  return ~v >>> 0;
};

// EMWIN sends a single member per ZIP. Its local header often has zero
// lengths (data descriptor), so use the central directory and verify the CRC.
const extract = (data: Uint8Array, codecs: Codecs) => {
  const b = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const word = (i: number) => b.getUint16(i, true);
  const long = (i: number) => b.getUint32(i, true);
  let end = data.length - 22;
  while (end >= 0 && end >= data.length - 65557 && long(end) !== 0x06054b50) {
    end--;
  }
  if (end < 0 || long(end) !== 0x06054b50 || word(end + 10) !== 1) {
    throw Error("Unsupported ZIP");
  }
  const c = long(end + 16);
  const local = long(c + 42);
  const size = long(c + 24);
  const n = long(c + 20);
  if (
    long(c) !== 0x02014b50 ||
    long(local) !== 0x04034b50 ||
    size > MAX_FILE ||
    !size ||
    word(c + 8) & 1 ||
    word(c + 10) !== word(local + 8)
  ) {
    throw Error("Invalid ZIP member");
  }
  const start = local + 30 + word(local + 26) + word(local + 28);
  if (start + n > c || c + 46 + word(c + 28) > end) {
    throw Error("Truncated ZIP");
  }
  const packed = data.subarray(start, start + n);
  let body;
  if (word(c + 10) === 8) {
    body = codecs.inflate_emwin(packed, size);
  } else if (word(c + 10) === 0) {
    body = packed.slice();
  } else {
    body = null;
  }
  if (!body || body.length !== size || crc32(body) !== long(c + 16)) {
    throw Error("Invalid ZIP checksum");
  }
  return {
    data: body,
    name: nameOf(data.subarray(c + 46, c + 46 + word(c + 28)))
  };
};

export const graphicType = (
  data: Uint8Array
): "image/gif" | "image/jpeg" | "image/png" | undefined => {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return "image/jpeg";
  }
  if (data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71) {
    return "image/png";
  }
  if (data[0] === 71 && data[1] === 73 && data[2] === 70 && data[3] === 56) {
    return "image/gif";
  }
};

export const payload = (
  info: Product,
  type: number,
  data: Uint8Array,
  zip: boolean,
  codecs: Codecs
): GoesFile => {
  let name = info.name.replace(/\.lrit$/i, "");
  if (zip) {
    try {
      const member = extract(data, codecs);
      data = member.data;
      name = member.name || name;
    } catch {
      // Keep the original archive available without previewing unverified data.
      return {...info, kind: "ZIP", data, name: name + ".zip"};
    }
  }
  let kind: GoesFile["kind"];
  if (graphicType(data)) {
    kind = "Graphic";
  } else if (info.product === 9) {
    kind = "EMWIN";
  } else if (type === 2) {
    kind = "Text";
  } else if (info.product === 8 || type === 130) {
    kind = "DCS";
  } else {
    kind = "Data";
  }
  if ((kind === "EMWIN" || kind === "Text") && !/\.txt$/i.test(name)) {
    name += ".txt";
  }
  return {...info, kind, name, data};
};

// File length is the *decompressed* data size. Preserve the HRIT headers in
// recovered raster files, as in NOAA's downloadable .lrit products.
export class Session {
  private prefix: Uint8Array = new Uint8Array();
  private h?: Header;
  private body: Uint8Array = new Uint8Array();
  private position = 0;
  private intact = true;
  sequence: number;
  constructor(
    private vc: number,
    private apid: number,
    sequence: number,
    private codecs: Codecs,
    private reserve: (bytes: number) => void
  ) {
    this.sequence = sequence;
  }
  get allocation(): number {
    return this.body.length;
  }
  get rows(): number {
    return this.h?.image ? this.position / this.h.image.width : 0;
  }
  append(
    part: Uint8Array,
    missing: number,
    seconds: number
  ): Strip | undefined {
    if (missing) {
      const img = this.h?.image;
      if (!img?.block || this.rows + missing >= img.rows) {
        throw Error("File discontinuity");
      }
      this.position += missing * img.width;
      this.intact = false;
    }
    if (!this.h) {
      const prefix = new Uint8Array(this.prefix.length + part.length);
      prefix.set(this.prefix);
      prefix.set(part, this.prefix.length);
      this.prefix = prefix;
      if (prefix.length < 16) {
        return;
      }
      const length = new DataView(prefix.buffer).getUint32(4);
      if (length < 16 || length > 65536) {
        throw Error("Invalid header length");
      }
      if (prefix.length < length) {
        return;
      }
      this.prefix = prefix.slice(0, length);
      part = prefix.subarray(length);
      this.h = header(this.prefix);
      this.reserve(this.h.bytes);
      this.body = new Uint8Array(this.h.bytes);
    }
    if (!part.length) {
      return;
    }
    const img = this.h.image;
    if (img?.block) {
      part = this.codecs.rice_line(part, img.width, img.block, img.flags);
      if (part.length !== img.width) {
        throw Error("Bad compressed row");
      }
    }
    if (this.position + part.length > this.body.length) {
      throw Error("Excess file data");
    }
    const start = this.position;
    this.body.set(part, start);
    this.position += part.length;
    if (!img) {
      return;
    }
    const row = Math.floor(start / img.width);
    const end = Math.floor(this.rows);
    if (end === row) {
      return;
    }
    const info = this.info(seconds);
    return {
      ...info,
      key: [
        this.vc,
        this.h.product,
        img.id,
        info.name,
        img.width,
        img.height
      ].join(":"),
      width: img.width,
      height: img.height,
      y: img.y + row,
      pixels: this.body.slice(row * img.width, end * img.width)
    };
  }
  private info(seconds: number): Product {
    const h = this.h!;
    return {
      seconds,
      vc: this.vc,
      product: h.product,
      name: h.name || `VC${this.vc}-AP${this.apid}-${this.sequence}.lrit`
    };
  }
  finish(seconds: number): GoesFile {
    if (!this.h || this.position !== this.body.length || !this.intact) {
      throw Error("Incomplete file");
    }
    const info = this.info(seconds);
    if (!this.h.image) {
      return payload(info, this.h.type, this.body, this.h.zip, this.codecs);
    }
    const data = new Uint8Array(this.prefix.length + this.body.length);
    data.set(this.prefix);
    data.set(this.body, this.prefix.length);
    return {
      ...info,
      kind: "HRIT",
      name:
        info.name.replace(/\.lrit$/i, "") +
        (this.h.image.height === this.h.image.rows
          ? ""
          : `-row${this.h.image.y}`) +
        ".lrit",
      data
    };
  }
}
