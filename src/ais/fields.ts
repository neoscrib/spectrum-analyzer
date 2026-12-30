import type {AisMessage} from "./model";

export interface AisReaders {
  size: (min: number, max?: number) => void;
  position: (
    lon: number,
    lat: number,
    lw?: number,
    aw?: number,
    scale?: number
  ) => void;
  sog: (at: number, scale?: number) => void;
  cog: (at: number) => void;
  heading: (at: number) => void;
  utc: (at: number) => void;
  dimensions: (at: number) => void;
  nav: (at: number) => void;
  epfd: (at: number) => void;
  date: () => void;
  acknowledgements: () => void;
}

export class Reader {
  readonly bytes: Uint8Array;
  readonly length: number;
  constructor(bytes: Uint8Array, length: number) {
    this.bytes = bytes;
    this.length = length;
  }
  u(start: number, n: number): number {
    if (start + n > this.length) {
      throw Error("Truncated AIS field");
    }
    let value = 0;
    for (let i = start; i < start + n; i++) {
      value = value * 2 + ((this.bytes[i >> 3]! >> (7 - (i & 7))) & 1);
    }
    return value;
  }
  s(start: number, n: number): number {
    const v = this.u(start, n);
    return v >= 2 ** (n - 1) ? v - 2 ** n : v;
  }
  text(start: number, n: number, preserve = false): string | null {
    let out = "";
    for (let i = 0; i + 6 <= n; i += 6) {
      const v = this.u(start + i, 6);
      out += String.fromCharCode(v < 32 ? v + 64 : v);
    }
    return preserve ? out : out.replace(/[@ ]+$/g, "").trim() || null;
  }
}

export const readFields = (m: AisMessage, r: Reader): AisReaders => {
  const d = m.data;
  const size = (min: number, max = min) => {
    if (m.bits < min || m.bits > max) {
      throw Error(`Unexpected type ${m.type} payload length (${m.bits} bits)`);
    }
  };
  const position = (
    lon: number,
    lat: number,
    lw = 28,
    aw = 27,
    scale = 600000
  ) => {
    const x = r.s(lon, lw) / scale;
    const y = r.s(lat, aw) / scale;
    d.position =
      Math.abs(x) <= 180 && Math.abs(y) <= 90 ? {lat: y, lon: x} : null;
    if (!d.position && x !== 181 && y !== 91) {
      m.warnings.push("Invalid geographic coordinates");
    }
  };
  const sog = (at: number, scale = 10) => {
    const v = r.u(at, 10);
    d.sog = v === 1023 ? null : v / scale;
    d.speedOverRange = v === 1022;
  };
  const cog = (at: number) => {
    const v = r.u(at, 12);
    d.cog = v < 3600 ? v / 10 : null;
    if (v > 3600) {
      m.warnings.push("Reserved course value");
    }
  };
  const heading = (at: number) => {
    const v = r.u(at, 9);
    d.heading = v < 360 ? v : null;
    if (v >= 360 && v !== 511) {
      m.warnings.push("Reserved heading value");
    }
  };
  const utc = (at: number) => {
    const v = r.u(at, 6);
    d.utcSecond = v < 60 ? v : null;
    d.timestampStatus =
      [
        "Unavailable",
        "Manual input",
        "Dead reckoning",
        "Positioning system inoperative"
      ][v - 60] ?? "UTC second";
  };
  const dimensions = (at: number) => {
    const x = {
      bow: r.u(at, 9),
      stern: r.u(at + 9, 9),
      port: r.u(at + 18, 6),
      starboard: r.u(at + 24, 6)
    };
    d.dimensions = Object.values(x).some(Boolean) ? x : null;
  };
  const nav = (at: number) => {
    const v = r.u(at, 4);
    d.navStatus = v === 15 ? null : v;
  };
  const epfd = (at: number) => {
    d.positioningSystem = r.u(at, 4);
  };
  const date = () => {
    const year = r.u(38, 14);
    const month = r.u(52, 4);
    const day = r.u(56, 5);
    const hour = r.u(61, 5);
    const minute = r.u(66, 6);
    const second = r.u(72, 6);
    d.utcDate = null;
    if (
      year >= 1970 &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31 &&
      hour < 24 &&
      minute < 60 &&
      second < 60
    ) {
      const time = new Date(
        Date.UTC(year, month - 1, day, hour, minute, second)
      );
      if (time.getUTCMonth() === month - 1 && time.getUTCDate() === day) {
        d.utcDate = time.toISOString();
      }
    }
  };
  const acknowledgements = () => {
    d.acknowledgements = [];
    for (let at = 40; at + 32 <= m.bits; at += 32) {
      (d.acknowledgements as unknown[]).push({
        mmsi: r.u(at, 30).toString().padStart(9, "0"),
        sequence: r.u(at + 30, 2)
      });
    }
  };
  return {
    size,
    position,
    sog,
    cog,
    heading,
    utc,
    dimensions,
    nav,
    epfd,
    date,
    acknowledgements
  };
};
