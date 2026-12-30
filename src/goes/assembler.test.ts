import "./goes.fixture";
import {required} from "../required.ts";
import {expect, it} from "vitest";
import * as native from "../wasm/goes";
import {Assembler, crc16} from "./assembler";
import {demoPackets, multiplex, packet} from "./fixtures";

it("isolates channels, ignores duplicate frames, handles count rollover and discards a corrupt packet", () => {
  const a = new Assembler(native);
  expect(crc16(new TextEncoder().encode("123456789"))).toBe(0x29b1);
  const frames = multiplex(demoPackets(9), 0xfffffe);
  for (const f of frames) {
    a.push(f, 0);
    a.push(f, 1);
    const other = f.slice();
    other[1] = 15;
    a.push(other, 0);
  }
  expect(a.take()).toMatchObject({
    files: 6,
    lines: 384,
    missing: 0,
    crcErrors: 0
  });
  const bad = frames[0]!.slice();
  bad[44]! ^= 1;
  a.push(bad, 2);
  expect(a.take().crcErrors).toBe(1);
});

it("handles a split packet header, an out-of-order image and dropped frames without presenting a partial file as complete", () => {
  const p = demoPackets(7);
  const filler = packet(3, 0, Array(864).fill(0), 2047);
  const a = new Assembler(native);
  const frames = multiplex(
    [filler, required(p[0]), ...p.slice(14), ...p.slice(1, 14)],
    0
  );
  expect(frames[1]![8]).toBe(required(p[0])[2]);
  for (const f of frames) {
    a.push(f, 1);
  }
  const result = a.take();
  expect(result.files).toBe(3);
  expect(required(result.strips[0]).y).toBe(96);
  const b = new Assembler(native);
  frames.forEach((f, n) => {
    if (n !== 4) {
      b.push(f, 1);
    }
  });
  const damaged = b.take();
  expect(damaged.missing).toBe(1);
  expect(damaged.files).toBe(2);
  expect(damaged.discarded).toBeGreaterThan(0);
});
