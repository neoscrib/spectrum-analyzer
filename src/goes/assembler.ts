import type {StreamCounts, Strip, GoesFile} from "./model";
import {type Codecs, Session, u16} from "./products";

export const crc16 = (data: Uint8Array): number => {
  let crc = 0xffff;
  for (const b of data) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 65535;
    }
  }
  return crc;
};
interface Channel {
  counter: number;
  partial?: Uint8Array | undefined;
}

// CCSDS VCDU → M_PDU → space packets → file sessions. A single IQ chunk
// can contain the tail of one transfer and the beginning of several others.
export class Assembler {
  readonly stats: StreamCounts = {
    idle: 0,
    missing: 0,
    packets: 0,
    crcErrors: 0,
    discarded: 0,
    lines: 0,
    files: 0,
    channels: {}
  };
  private channels = new Map<number, Channel>();
  private sessions = new Map<number, Session>();
  private strips: Strip[] = [];
  private products: GoesFile[] = [];
  constructor(private codecs: Codecs) {}
  push(frames: Uint8Array, seconds: number): void {
    for (let i = 0; i + 892 <= frames.length; i += 892) {
      const f = frames.subarray(i, i + 892);
      const vc = f[1]! & 63;
      if (vc === 63) {
        this.stats.idle++;
        continue;
      }
      const counter = f[2]! * 65536 + u16(f, 3);
      let ch = this.channels.get(vc);
      if (!ch) {
        ch = {counter};
        this.channels.set(vc, ch);
      } else {
        const step = (counter - ch.counter) & 0xffffff;
        if (!step) {
          continue;
        }
        if (step !== 1) {
          if (step < 0x800000) {
            this.stats.missing += step - 1;
          }
          ch.partial = undefined;
        }
        ch.counter = counter;
      }
      const {[vc]: framesSeen = 0} = this.stats.channels;
      Object.assign(this.stats.channels, {[vc]: framesSeen + 1});
      const first = u16(f, 6) & 2047;
      const zone = f.subarray(8);
      if (first !== 2047 && first > zone.length) {
        ch.partial = undefined;
        this.stats.discarded++;
        continue;
      }
      if (ch.partial) {
        const extra = zone.subarray(0, first);
        const b = new Uint8Array(ch.partial.length + extra.length);
        b.set(ch.partial);
        b.set(extra, ch.partial.length);
        ch.partial = undefined;
        const n = b.length < 6 ? Infinity : u16(b, 4) + 7;
        if (n <= b.length) {
          this.packet(vc, b.subarray(0, n), seconds);
        } else if (first === 2047) {
          ch.partial = b;
        }
      }
      for (let pos = first; pos < zone.length;) {
        if (pos + 6 > zone.length) {
          ch.partial = zone.slice(pos);
          break;
        }
        const n = u16(zone, pos + 4) + 7;
        if (pos + n > zone.length) {
          ch.partial = zone.slice(pos);
          break;
        }
        this.packet(vc, zone.subarray(pos, pos + n), seconds);
        pos += n;
      }
    }
  }
  private packet(vc: number, b: Uint8Array, seconds: number) {
    const apid = u16(b, 0) & 2047;
    if (apid === 2047) {
      return;
    }
    const key = vc * 2048 + apid;
    if (b.length < 8 || crc16(b.subarray(6)) !== 0) {
      this.stats.crcErrors++;
      return;
    }
    this.stats.packets++;
    const seq = u16(b, 2) & 16383;
    const flags = b[2]! >> 6;
    const first = !!(flags & 1);
    const last = !!(flags & 2);
    let file = this.sessions.get(key);
    try {
      if (first) {
        if (b.length < 18) {
          throw Error("Short session header");
        }
        if (file) {
          this.stats.discarded++;
        }
        this.sessions.delete(key);
        if (this.sessions.size >= 64) {
          throw Error("Too many sessions");
        }
        file = new Session(vc, apid, seq, this.codecs, (bytes) => {
          for (const session of this.sessions.values()) {
            bytes += session.allocation;
          }
          if (bytes > 48 * 1024 * 1024) {
            throw Error("File buffer limit");
          }
        });
        this.sessions.set(key, file);
      }
      if (!file) {
        return;
      } // Tuned in mid-transfer. Wait for a complete header.
      const step = (seq - file.sequence) & 16383;
      if (!step && !first) {
        return;
      }
      file.sequence = seq;
      const strip = file.append(
        b.subarray(first ? 16 : 6, b.length - 2),
        first ? 0 : step - 1,
        seconds
      );
      if (strip) {
        this.stats.lines += strip.pixels.length / strip.width;
        this.strips.push(strip);
      }
      if (last) {
        const product = file.finish(seconds);
        this.products.push(product);
        this.stats.files++;
        this.sessions.delete(key);
      }
    } catch {
      this.sessions.delete(key);
      this.stats.discarded++;
    }
  }
  get hasFiles(): boolean {
    return this.products.length > 0;
  }
  take(): StreamCounts & {strips: Strip[]; products: GoesFile[]} {
    const result = {
      ...this.stats,
      channels: {...this.stats.channels},
      strips: this.strips,
      products: this.products
    };
    this.strips = [];
    this.products = [];
    return result;
  }
}
