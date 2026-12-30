import {required} from "../required.ts";
import {expect, it} from "vitest";
import {parseAis} from "./parse";
import {aisDefaults} from "./model";
import {VesselTracker, aisField, aisPosition} from "./tracker";
import {raw} from "./ais.fixture";

it("bounds the vessel registry, raw retention and unique-MMSI memory", () => {
  const tracker = new VesselTracker(aisDefaults);
  const template = parseAis(raw("class-a-1"));
  for (let i = 0; i < 4200; i++) {
    tracker.ingest({...template, mmsi: String(100000000 + i)});
  }
  expect(tracker.snapshot(0)).toHaveLength(512);
  expect(tracker.unique).toBe(4096);
  expect(tracker.uniqueCapped).toBe(true);
  expect(tracker.messages).toHaveLength(128);
  expect(tracker.evicted).toBe(4200 - 512);
});

it("merges type 24 parts independently, retains field timestamps, expires current values and bounds history", () => {
  const t = new VesselTracker({
    ...aisDefaults,
    positionSeconds: 30,
    staticSeconds: 60,
    expireSeconds: 100
  });
  t.ingest(parseAis(raw("static-b", 0)));
  t.ingest(parseAis(raw("static-a", 5)));
  t.ingest(parseAis(raw("class-b-18", 10)));
  let v = required(t.snapshot(10)[0]);
  expect(v.messages).toBe(3);
  expect(aisField(v, "name", 10, t.options)).toBe("SPECTRUM CLASS B");
  expect(aisField(v, "callsign", 10, t.options)).toBe("WXY9876");
  expect(v.fields.name?.at).toBe(5);
  expect(aisPosition(v, 10, t.options)).toBeDefined();
  expect(aisPosition(v, 41, t.options)).toBeUndefined();
  expect(aisField(v, "callsign", 61, t.options)).toBeUndefined();
  expect(aisField(v, "name", 61, t.options)).toBe("SPECTRUM CLASS B");
  t.ingest(parseAis(raw("static-a", 20)));
  expect(required(t.snapshot(20)[0]).fields.callsign?.at).toBe(0);
  expect(t.snapshot(121)).toEqual([]);
  for (let i = 0; i < 300; i++) {
    const m = parseAis(raw("class-a-1", i));
    m.data.position = {lat: 46 + i * 0.00001, lon: -92};
    t.ingest(m);
  }
  v = required(t.snapshot(299)[0]);
  expect(v.trail.length).toBeLessThanOrEqual(256);
  expect(v.recent.length).toBe(8);
  expect(t.messages).toHaveLength(128);
  const unavailable = parseAis(raw("unavailable-position", 300));
  unavailable.mmsi = v.mmsi;
  t.ingest(unavailable);
  expect(
    aisPosition(required(t.snapshot(300)[0]), 300, t.options)
  ).toBeUndefined();
  t.discontinuity();
  expect(required(t.snapshot(301)[0]).trail).toEqual([]);
});

it("keeps entity types separate and never plots an unavailable or fabricated position", () => {
  const t = new VesselTracker(aisDefaults);
  for (const name of [
    "class-a-1",
    "class-b-18",
    "base-station",
    "sar-aircraft",
    "navigation-aid",
    "unavailable-position"
  ]) {
    t.ingest(parseAis(raw(name)));
  }
  const vessels = t.snapshot(0);
  expect(new Set(vessels.map((v) => v.kind))).toEqual(
    new Set(["ship", "base", "sar", "aid"])
  );
  expect(vessels.filter((v) => aisPosition(v, 0, aisDefaults))).toHaveLength(5);
});
