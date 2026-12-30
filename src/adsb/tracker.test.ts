import {required} from "../required.ts";
import {expect, it} from "vitest";
import {adsbDefaults, field} from "./model";
import {AircraftTracker} from "./tracker";
import {
  KNOWN_FRAMES,
  identification,
  positionFrame,
  velocityFrame
} from "./fixtures";
import {resolve, parse} from "./adsb.fixture";

it("globally resolves the published pair without receiver coordinates", () => {
  const t = new AircraftTracker(adsbDefaults, resolve);
  t.ingest(parse(KNOWN_FRAMES[1], 1));
  expect(required(t.snapshot(1)[0]).position).toBeUndefined();
  t.ingest(parse(KNOWN_FRAMES[2], 2));
  const pos = required(t.snapshot(2)[0]).position!;
  expect(pos.lat).toBeCloseTo(52.26578, 4);
  expect(pos.lon).toBeCloseTo(3.93891, 4);
  expect(pos.method).toBe("global");
});

it("rejects old, incompatible and interrupted pairs", () => {
  const t = new AircraftTracker(adsbDefaults, resolve);
  t.ingest(parse(KNOWN_FRAMES[1], 1));
  t.ingest(parse(KNOWN_FRAMES[2], 12));
  expect(required(t.snapshot(12)[0]).position).toBeUndefined();
  t.resetPositions();
  t.ingest(parse(KNOWN_FRAMES[1], 13));
  expect(required(t.snapshot(13)[0]).position).toBeUndefined();
});

it("supports opt-in receiver-local and recent-aircraft local CPR", () => {
  const receiver = {lat: 52.25, lon: 3.9};
  const t = new AircraftTracker(
    {...adsbDefaults, receiver, localCpr: true},
    resolve
  );
  t.ingest(parse(KNOWN_FRAMES[1], 1));
  expect(required(t.snapshot(1)[0]).position?.method).toBe("local-receiver");
  const global = new AircraftTracker(adsbDefaults, resolve);
  global.ingest(parse(KNOWN_FRAMES[1], 1));
  global.ingest(parse(KNOWN_FRAMES[2], 2));
  global.ingest(parse(KNOWN_FRAMES[2], 14));
  expect(required(global.snapshot(14)[0]).position?.method).toBe(
    "local-aircraft"
  );
});

it("resolves surface pairs near a reference, leaving unreferenced surface data unavailable", () => {
  const t = new AircraftTracker(
    {...adsbDefaults, receiver: {lat: 45.9, lon: -93.3}},
    resolve
  );
  const noRef = new AircraftTracker(adsbDefaults, resolve);
  for (const [at, odd] of [
    [1, false],
    [2, true]
  ] as const) {
    const m = parse(positionFrame(0x123456, 45.91, -93.31, odd, true), at);
    t.ingest(m);
    noRef.ingest(m);
  }
  expect(required(t.snapshot(2)[0]).position?.lat).toBeCloseTo(45.91, 3);
  expect(required(t.snapshot(2)[0]).position?.method).toBe("surface-pair");
  expect(required(noRef.snapshot(2)[0]).position).toBeUndefined();
});

it("uses recent local CPR across a latitude-zone boundary and rejects mixed sources", () => {
  const t = new AircraftTracker(adsbDefaults, resolve);
  t.ingest(parse(positionFrame(0x998877, 10.4703, 20, false), 1));
  t.ingest(parse(positionFrame(0x998877, 10.4703, 20, true), 2));
  t.ingest(parse(positionFrame(0x998877, 10.4707, 20, true), 3));
  expect(required(t.snapshot(3)[0]).position?.lat).toBeCloseTo(10.4707, 3);
  const mixed = new AircraftTracker(adsbDefaults, resolve);
  mixed.ingest(parse(KNOWN_FRAMES[1], 1));
  mixed.ingest({...parse(KNOWN_FRAMES[2], 2), source: 5});
  expect(required(mixed.snapshot(2)[0]).position).toBeUndefined();
});

it("bounds trails and raw frames and reacquires expired identities", () => {
  const t = new AircraftTracker(adsbDefaults, resolve);
  for (let seconds = 1; seconds < 700; seconds++) {
    t.ingest(
      parse(positionFrame(0x889977, 45.9, -93.3, seconds % 2 === 1), seconds)
    );
  }
  const a = required(t.snapshot(700)[0]);
  expect(a.trail.length).toBeLessThanOrEqual(120);
  expect(a.recent).toHaveLength(12);
  t.expire(1100);
  expect(t.snapshot(1100)).toHaveLength(0);
  t.ingest(parse(identification(0x889977, "REAPPEAR"), 1101));
  expect(required(t.snapshot(1101)[0]).messages).toBe(1);
  expect(required(t.snapshot(1101)[0]).position).toBeUndefined();
});

it("rejects implausible jumps and out-of-range receiver solutions", () => {
  const t = new AircraftTracker(adsbDefaults, resolve);
  t.ingest(parse(positionFrame(0x123456, 45.9, -93.3, false), 1));
  t.ingest(parse(positionFrame(0x123456, 45.9, -93.3, true), 2));
  t.ingest(parse(positionFrame(0x123456, 30, -80, false), 3));
  t.ingest(parse(positionFrame(0x123456, 30, -80, true), 4));
  expect(required(t.snapshot(4)[0]).position?.lat).toBeCloseTo(45.9, 3);
  expect(t.rejected).toBeGreaterThan(0);
  const far = new AircraftTracker(
    {...adsbDefaults, receiver: {lat: 0, lon: 0}},
    resolve
  );
  far.ingest(parse(KNOWN_FRAMES[1], 1));
  far.ingest(parse(KNOWN_FRAMES[2], 2));
  expect(required(far.snapshot(2)[0]).position).toBeUndefined();
});

it("bounds registry, trails and recent frames and tracks freshness per field", () => {
  const t = new AircraftTracker(adsbDefaults, resolve);
  const id = parse(identification(0x123456, "FRESH"), 1);
  t.ingest(id);
  t.ingest(parse(velocityFrame(0x123456), 2));
  const a = required(t.snapshot(3)[0]);
  expect(field(a, "callsign", 50)).toBe("FRESH   ");
  expect(field(a, "groundSpeed", 50)).toBeUndefined();
  for (let n = 0; n < 700; n++) {
    t.ingest({...id, address: n.toString(16).padStart(6, "0"), seconds: 3});
  }
  expect(t.snapshot(3).length).toBeLessThanOrEqual(512);
  expect(t.evicted).toBeGreaterThan(0);
  expect(t.snapshot(64)).toHaveLength(0);
  t.expire(310);
  expect(t.snapshot(310)).toHaveLength(0);
});

it("rejects mismatched latitude zones in the native resolver", () => {
  const a = parse(positionFrame(0x123456, 45.5462, -93, false)).cpr!;
  const b = parse(positionFrame(0x123456, 45.5463, -93, true)).cpr!;
  expect(resolve(0, {lat: 0, lon: 0}, a, b, true)).toBeNull();
});
