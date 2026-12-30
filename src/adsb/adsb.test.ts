import {expect, it} from "vitest";
import {adsbDefaults} from "./model";
import {AircraftTracker} from "./tracker";
import {
  KNOWN_FRAMES,
  bits,
  crc,
  frame,
  identification,
  positionFrame,
  withParity
} from "./fixtures";
import {resolve, parse, tryParse} from "./adsb.fixture";

it("decodes published identification, altitude and velocity vectors", () => {
  expect(parse(KNOWN_FRAMES[0]).callsign?.trim()).toBe("KLM1023");
  expect(parse(KNOWN_FRAMES[1]).baroAltitude).toBe(38000);
  const v = parse(KNOWN_FRAMES[3]);
  expect(v.groundSpeed).toBeCloseTo(159.2, 1);
  expect(v.heading).toBeCloseTo(182.88, 1);
  expect(v.gnssRate).toBe(-832);
  for (const h of KNOWN_FRAMES) {
    expect(crc(Buffer.from(h, "hex"))).toBe(0);
  }
});

it("checks 56-bit DF11 PI with nonzero interrogator and AP against verified ICAO cache", () => {
  const id = 0x40621d;
  parse(KNOWN_FRAMES[1]);
  const df11 = withParity(
    Uint8Array.from([0x5d, 0x40, 0x62, 0x1d, 0, 0, 0]),
    37
  );
  expect(parse(df11).df).toBe(11);
  expect(parse(df11).syndrome).toBe(37);
  const ap = withParity(Uint8Array.from([0x20, 0, 0, 0, 0, 0, 0]), id);
  expect(parse(ap).address).toBe("40621D");
  expect(crc(Buffer.from(ap, "hex"))).toBe(id);
  const unknown = withParity(
    Uint8Array.from([0x20, 0, 0, 0, 0, 0, 0]),
    0xabcdef
  );
  expect(tryParse(unknown)).toBeUndefined();
});

it("separates clean frames, conservative one-bit corrections and uncorrectable damage", () => {
  const clean = identification(0xabc123, "TEST123");
  parse(clean);
  const b = Buffer.from(clean, "hex");
  b[6]! ^= 4;
  const repaired = parse(b.toString("hex"));
  expect(repaired.corrected).toBe(1);
  expect(repaired.hex).toBe(clean);
  expect(repaired.original).not.toBe(clean);
  b[7]! ^= 8;
  expect(tryParse(b.toString("hex"))).toBeUndefined();
  const unknown = Buffer.from(identification(0xaabbcc, "UNKNOWN"), "hex");
  unknown[6]! ^= 4;
  expect(tryParse(unknown.toString("hex"))).toBeUndefined();
});

it("decodes applicable DF18 and preserves non-ICAO identities distinctly", () => {
  const me = Buffer.from(identification(0x123456, "NONTRANS"), "hex").subarray(
    4,
    11
  );
  const nt = parse(frame(0x123456, me, 18, 0));
  expect(nt.df).toBe(18);
  expect(nt.callsign).toBe("NONTRANS");
  expect(nt.icao).toBe(true);
  const other = parse(frame(0x123456, me, 18, 1));
  expect(other.icao).toBe(false);
  const tracker = new AircraftTracker(adsbDefaults, resolve);
  tracker.ingest(nt);
  tracker.ingest(other);
  expect(tracker.snapshot(1)).toHaveLength(2);
});

it("preserves unsupported type codes as raw frames without position", () => {
  const me = new Uint8Array(7);
  bits(me, 1, 5, 30);
  const m = parse(frame(0x123456, me));
  expect(m.typeCode).toBe(30);
  expect(m.hex).toHaveLength(28);
  expect(m.cpr).toBeUndefined();
});

it("decodes emergency, squawk, GNSS altitude and airspeed status when transmitted", () => {
  const status = new Uint8Array(7);
  bits(status, 1, 5, 28);
  bits(status, 6, 8, 1);
  bits(status, 9, 11, 1);
  bits(status, 12, 24, 0x1555);
  const m = parse(frame(0x123456, status));
  expect(m.emergency).toBe(1);
  expect(m.squawk).toMatch(/^\d{4}$/);
  const gnss = Buffer.from(positionFrame(0x123456, 45.5462, -93, false), "hex");
  bits(gnss, 33, 37, 20);
  gnss.fill(0, 11);
  expect(parse(withParity(gnss)).gnssAltitude).toBe(12000);
  const velocity = new Uint8Array(7);
  bits(velocity, 1, 5, 19);
  bits(velocity, 6, 8, 3);
  bits(velocity, 14, 14, 1);
  bits(velocity, 15, 24, 256);
  bits(velocity, 26, 35, 201);
  const v = parse(frame(0x123456, velocity));
  expect(v.ias).toBe(200);
  expect(v.heading).toBe(90);
});
