import type {AisMessage, AisRawFrame} from "./model";
export const descriptions: Record<number, string> = {
  1: "Class A position",
  2: "Class A assigned position",
  3: "Class A special position",
  4: "Base station",
  5: "Static & voyage",
  6: "Addressed binary",
  7: "Binary acknowledgement",
  8: "Broadcast binary",
  9: "SAR aircraft",
  10: "UTC inquiry",
  11: "UTC/date response",
  12: "Addressed safety text",
  13: "Safety acknowledgement",
  14: "Broadcast safety text",
  15: "Interrogation",
  16: "Assignment command",
  17: "GNSS corrections",
  18: "Class B position",
  19: "Extended Class B position",
  20: "Data-link management",
  21: "Aid to navigation",
  22: "Channel management",
  23: "Group assignment",
  24: "Class B static",
  25: "Single-slot binary",
  26: "Multi-slot binary",
  27: "Long-range position"
};
class Reader {
  readonly bytes: Uint8Array;
  readonly length: number;
  constructor(bytes: Uint8Array, length: number) {
    this.bytes = bytes;
    this.length = length;
  }
  u(start: number, n: number) {
    if (start + n > this.length) {
      throw Error("Truncated AIS field");
    }
    let value = 0;
    for (let i = start; i < start + n; i++) {
      value = value * 2 + ((this.bytes[i >> 3] >> (7 - (i & 7))) & 1);
    }
    return value;
  }
  s(start: number, n: number) {
    const v = this.u(start, n);
    return v >= 2 ** (n - 1) ? v - 2 ** n : v;
  }
  text(start: number, n: number, preserve = false) {
    let out = "";
    for (let i = 0; i + 6 <= n; i += 6) {
      const v = this.u(start + i, 6);
      out += String.fromCharCode(v < 32 ? v + 64 : v);
    }
    return preserve ? out : out.replace(/[@ ]+$/g, "").trim() || null;
  }
}
/** Only FCS-valid RF payloads enter this parser. Undefined means absent from
 * this message; null means explicitly unavailable and clears current data. */
export function parseAis(raw: AisRawFrame): AisMessage {
  const r = new Reader(
    Uint8Array.from(raw.hex.match(/../g) ?? [], (v) => parseInt(v, 16)),
    raw.bits
  );
  const m: AisMessage = {
    ...raw,
    type: 0,
    repeat: 0,
    mmsi: "",
    description: "Unknown AIS message",
    supported: false,
    valid: false,
    warnings: [],
    data: {}
  };
  const d = m.data;
  try {
    if (
      raw.hex.length % 2 !== 0 ||
      !/^[0-9a-f]+$/i.test(raw.hex) ||
      raw.bits !== r.bytes.length * 8 ||
      raw.bits < 40 ||
      raw.bits > 1280
    ) {
      throw Error("Invalid AIS payload length");
    }
    m.type = r.u(0, 6);
    m.repeat = r.u(6, 2);
    const id = r.u(8, 30);
    m.mmsi = String(id).padStart(9, "0");
    m.description = descriptions[m.type] ?? `Unsupported AIS type ${m.type}`;
    if (id === 0 || id > 999999999) {
      throw Error("Invalid MMSI");
    }
    const size = (min: number, max = min) => {
      if (raw.bits < min || raw.bits > max) {
        throw Error(
          `Unexpected type ${m.type} payload length (${raw.bits} bits)`
        );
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
      for (let at = 40; at + 32 <= raw.bits; at += 32) {
        (d.acknowledgements as unknown[]).push({
          mmsi: r.u(at, 30).toString().padStart(9, "0"),
          sequence: r.u(at + 30, 2)
        });
      }
    };
    m.supported = true;
    switch (m.type) {
      case 1:
      case 2:
      case 3: {
        size(168);
        m.kind = "ship";
        d.class = "A";
        nav(38);
        const rot = r.s(42, 8);
        d.rot =
          rot === -128 || Math.abs(rot) === 127
            ? null
            : Math.sign(rot) * (rot / 4.733) ** 2;
        if (Math.abs(rot) === 127) {
          if (rot > 0) {
            d.rotIndicator = "Right >5°/30s";
          } else {
            d.rotIndicator = "Left >5°/30s";
          }
        } else if (rot === -128) {
          d.rotIndicator = "Unavailable";
        } else {
          d.rotIndicator = "Measured";
        }
        sog(50);
        d.accuracy = !!r.u(60, 1);
        position(61, 89);
        cog(116);
        heading(128);
        utc(137);
        d.manoeuvre = r.u(143, 2);
        d.raim = !!r.u(148, 1);
        d.radioState = r.u(149, 19);
        break;
      }
      case 4:
      case 11:
        size(168);
        if (m.type === 4) {
          m.kind = "base";
        }
        date();
        d.accuracy = !!r.u(78, 1);
        position(79, 107);
        epfd(134);
        d.raim = !!r.u(148, 1);
        d.radioState = r.u(149, 19);
        break;
      case 5: {
        size(424);
        m.kind = "ship";
        d.class = "A";
        d.aisVersion = r.u(38, 2);
        d.imo = r.u(40, 30) || null;
        d.callsign = r.text(70, 42);
        d.name = r.text(112, 120);
        d.shipType = r.u(232, 8) || null;
        dimensions(240);
        epfd(270);
        const mo = r.u(274, 4);
        const dy = r.u(278, 5);
        const hr = r.u(283, 5);
        const mi = r.u(288, 6);
        d.eta =
          mo || dy || hr !== 24 || mi !== 60
            ? {
                month: mo >= 1 && mo <= 12 ? mo : null,
                day: dy >= 1 && dy <= 31 ? dy : null,
                hour: hr < 24 ? hr : null,
                minute: mi < 60 ? mi : null
              }
            : null;
        d.draughtM = r.u(294, 8) ? r.u(294, 8) / 10 : null;
        d.destination = r.text(302, 120);
        d.dataTerminalReady = r.u(422, 1) === 0;
        break;
      }
      case 9:
        size(168);
        m.kind = "sar";
        d.altitudeM = r.u(38, 12) === 4095 ? null : r.u(38, 12);
        d.altitudeOverRange = r.u(38, 12) === 4094;
        sog(50, 1);
        d.accuracy = !!r.u(60, 1);
        position(61, 89);
        cog(116);
        utc(128);
        d.altitudeSensor = r.u(134, 1);
        d.dataTerminalReady = !r.u(142, 1);
        d.assigned = !!r.u(146, 1);
        d.raim = !!r.u(147, 1);
        d.radioSelector = r.u(148, 1);
        d.radioState = r.u(149, 19);
        break;
      case 18:
      case 19:
        size(m.type === 18 ? 168 : 312);
        m.kind = "ship";
        d.class = "B";
        sog(46);
        d.accuracy = !!r.u(56, 1);
        position(57, 85);
        cog(112);
        heading(124);
        utc(133);
        if (m.type === 18) {
          d.csUnit = !!r.u(141, 1);
          d.display = !!r.u(142, 1);
          d.dsc = !!r.u(143, 1);
          d.band = !!r.u(144, 1);
          d.message22 = !!r.u(145, 1);
          d.assigned = !!r.u(146, 1);
          d.raim = !!r.u(147, 1);
          d.radioSelector = r.u(148, 1);
          d.radioState = r.u(149, 19);
        } else {
          d.name = r.text(143, 120);
          d.shipType = r.u(263, 8) || null;
          dimensions(271);
          epfd(301);
          d.raim = !!r.u(305, 1);
          d.dataTerminalReady = !r.u(306, 1);
          d.assigned = !!r.u(307, 1);
        }
        break;
      case 21:
        size(272, 360);
        m.kind = "aid";
        d.aidType = r.u(38, 5);
        d.name = r.text(43, 120);
        d.accuracy = !!r.u(163, 1);
        position(164, 192);
        dimensions(219);
        epfd(249);
        utc(253);
        d.offPosition = !!r.u(259, 1);
        d.regional = r.u(260, 8);
        d.raim = !!r.u(268, 1);
        d.virtual = !!r.u(269, 1);
        d.assigned = !!r.u(270, 1);
        if (raw.bits > 272) {
          d.name =
            (
              (r.text(43, 120, true) ?? "") +
              (r.text(272, Math.floor((raw.bits - 272) / 6) * 6, true) ?? "")
            )
              .replace(/[@ ]+$/g, "")
              .trim() || null;
        }
        break;
      case 24: {
        m.kind = "ship";
        d.class = "B";
        d.part = r.u(38, 2);
        if (d.part === 0) {
          size(160, 168);
          d.name = r.text(40, 120);
        } else if (d.part === 1) {
          size(168);
          d.shipType = r.u(40, 8) || null;
          d.vendor = r.text(48, 18);
          d.model = r.u(66, 4);
          d.serial = r.u(70, 20);
          d.callsign = r.text(90, 42);
          if (m.mmsi.startsWith("98")) {
            d.mothershipMmsi = String(r.u(132, 30)).padStart(9, "0");
          } else {
            dimensions(132);
          }
        } else {
          throw Error("Reserved type 24 part");
        }
        break;
      }
      case 27: {
        size(96);
        m.kind = "ship";
        d.accuracy = !!r.u(38, 1);
        d.raim = !!r.u(39, 1);
        nav(40);
        position(44, 62, 18, 17, 600);
        const s = r.u(79, 6);
        const c = r.u(85, 9);
        d.sog = s === 63 ? null : s;
        d.speedOverRange = s === 62;
        d.cog = c < 360 ? c : null;
        d.gnssPositionCurrent = r.u(94, 1) === 0;
        break;
      }
      case 6:
      case 8: {
        size(m.type === 6 ? 88 : 56, 1008);
        let at = 40;
        if (m.type === 6) {
          d.sequence = r.u(38, 2);
          d.destinationMmsi = String(r.u(40, 30)).padStart(9, "0");
          d.retransmit = !!r.u(70, 1);
          at = 72;
        }
        d.dac = r.u(at, 10);
        d.functionId = r.u(at + 10, 6);
        d.binaryStartBit = at + 16;
        d.binaryBits = raw.bits - at - 16;
        break;
      }
      case 7:
      case 13:
        size(72, 168);
        if ((raw.bits - 40) % 32) {
          throw Error("Invalid acknowledgement length");
        }
        acknowledgements();
        break;
      case 10:
        size(72);
        d.destinationMmsi = String(r.u(40, 30)).padStart(9, "0");
        break;
      case 12:
        size(72, 1008);
        d.sequence = r.u(38, 2);
        d.destinationMmsi = String(r.u(40, 30)).padStart(9, "0");
        d.retransmit = !!r.u(70, 1);
        d.text = r.text(72, Math.floor((raw.bits - 72) / 6) * 6);
        break;
      case 14:
        size(40, 1008);
        d.text = r.text(40, Math.floor((raw.bits - 40) / 6) * 6);
        break;
      case 20:
        size(72, 160);
        d.reservations = [];
        for (let at = 40; at + 30 <= raw.bits; at += 30) {
          (d.reservations as unknown[]).push({
            offset: r.u(at, 12),
            slots: r.u(at + 12, 4),
            timeout: r.u(at + 16, 3),
            increment: r.u(at + 19, 11)
          });
        }
        break;
      case 25:
      case 26: {
        size(m.type === 25 ? 40 : 64, m.type === 25 ? 168 : 1064);
        d.addressed = !!r.u(38, 1);
        d.structured = !!r.u(39, 1);
        let at = 40;
        if (d.addressed) {
          d.destinationMmsi = String(r.u(at, 30)).padStart(9, "0");
          at += 30;
        }
        if (d.structured) {
          d.dac = r.u(at, 10);
          d.functionId = r.u(at + 10, 6);
          at += 16;
        }
        d.binaryStartBit = at;
        d.binaryBits = raw.bits - at - (m.type === 26 ? 20 : 0);
        if ((d.binaryBits as number) < 0) {
          throw Error("Truncated binary message");
        }
        if (m.type === 26) {
          d.radioSelector = r.u(raw.bits - 20, 1);
          d.radioState = r.u(raw.bits - 19, 19);
        }
        break;
      }
      default:
        m.supported = false;
        break;
    }
    m.valid = true;
  } catch (error) {
    m.warnings.push(error instanceof Error ? error.message : String(error));
  }
  return m;
}
/** RF payload order (MSB per byte) -> NMEA armoring. Each sentence, including
 * CRLF, is <=82 chars. Only the last fragment contains fill bits. */
export function aisNmea(frame: AisRawFrame, sequence = 0): string[] {
  const r = new Reader(
    Uint8Array.from(frame.hex.match(/../g) ?? [], (x) => parseInt(x, 16)),
    frame.bits
  );
  let payload = "";
  for (let at = 0; at < frame.bits; at += 6) {
    const count = Math.min(6, frame.bits - at);
    const v = r.u(at, count) * 2 ** (6 - count);
    payload += String.fromCharCode(v + 48 + (v >= 40 ? 8 : 0));
  }
  const parts = Math.ceil(payload.length / 60);
  const out: string[] = [];
  for (let i = 0; i < parts; i++) {
    const fill = i === parts - 1 ? (6 - (frame.bits % 6)) % 6 : 0;
    const body = `AIVDM,${parts},${i + 1},${parts > 1 ? sequence % 10 : ""},${frame.channel},${payload.slice(i * 60, (i + 1) * 60)},${fill}`;
    const checksum = body
      .split("")
      .reduce((v, c) => v ^ c.charCodeAt(0), 0)
      .toString(16)
      .toUpperCase()
      .padStart(2, "0");
    out.push(`!${body}*${checksum}`);
  }
  return out;
}
