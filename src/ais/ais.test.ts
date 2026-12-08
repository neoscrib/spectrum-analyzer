import { expect, it } from "vitest";
import reference from "./vectors.json";
import { parseAis, aisNmea } from "./parse";
import {
  aisDefaults,
  AIS_CENTER,
  validateAis,
  type AisRawFrame,
} from "./model";
import { VesselTracker, aisField, aisPosition } from "./tracker";
import { defaults, moveCenter, validateSettings } from "../model";
import { inspectCu8Replay } from "../recording/replay";
import { sourceDefaults, validateSourceDecoder } from "../sources/model";
const raw = (name: string, seconds = 0): AisRawFrame => {
  const v = reference.vectors.find((v) => v.name === name)!;
  return {
    channel: v.channel as "A" | "B",
    sample: seconds * 2400000,
    seconds,
    bits: v.bits,
    hex: v.hex,
    fcsHex: "0000",
    fcsValid: true,
    frequencyOffsetHz: 0,
    signalDbfs: -25,
  };
};
it("bounds the vessel registry, raw retention and unique-MMSI memory", () => {
  const tracker = new VesselTracker(aisDefaults),
    template = parseAis(raw("class-a-1"));
  for (let i = 0; i < 4200; i++)
    tracker.ingest({ ...template, mmsi: String(100000000 + i) });
  expect(tracker.snapshot(0)).toHaveLength(512);
  expect(tracker.unique).toBe(4096);
  expect(tracker.uniqueCapped).toBe(true);
  expect(tracker.messages).toHaveLength(128);
  expect(tracker.evicted).toBe(4200 - 512);
});
it("parses all prioritized types against independently encoded pyais fields", () => {
  for (const v of reference.vectors) {
    const m = parseAis(raw(v.name)),
      e = v.expected as Record<string, any>;
    expect(m.valid, v.name + ": " + m.warnings).toBe(true);
    expect(m.type).toBe(e.msg_type);
    expect(m.mmsi).toBe(String(e.mmsi));
    if (v.name === "invalid-coordinate") {
      expect(m.data.position).toBeNull();
      expect(m.warnings).toContain("Invalid geographic coordinates");
      continue;
    }
    if (
      [1, 2, 3, 4, 9, 11, 18, 19, 21, 27].includes(m.type) &&
      e.lon !== undefined &&
      e.lat !== undefined
    ) {
      if (Math.abs(e.lon) > 180 || Math.abs(e.lat) > 90)
        expect(m.data.position).toBeNull();
      else {
        expect(m.data.position?.lon, v.name).toBeCloseTo(e.lon, 4);
        expect(m.data.position?.lat, v.name).toBeCloseTo(e.lat, 4);
      }
    }
    for (const [target, source] of [
      ["sog", "speed"],
      ["cog", "course"],
      ["heading", "heading"],
    ] as const) {
      if (e[source] === undefined || ![1, 2, 3, 9, 18, 19, 27].includes(m.type))
        continue;
      const missing =
        (source === "heading" && e[source] === 511) ||
        (source === "course" && e[source] >= 360) ||
        (source === "speed" &&
          e[source] >= 102.3 &&
          m.type !== 9 &&
          m.type !== 27);
      if (missing) expect(m.data[target], v.name).toBeNull();
      else expect(m.data[target], v.name).toBeCloseTo(e[source], 1);
    }
    if (e.shipname !== undefined)
      expect(m.data.name).toBe(e.shipname.trim() || null);
    if (e.callsign !== undefined)
      expect(m.data.callsign).toBe(e.callsign.trim() || null);
    if (e.destination !== undefined)
      expect(m.data.destination).toBe(e.destination.trim() || null);
    if (
      e.to_bow !== undefined &&
      e.to_bow + e.to_stern + e.to_port + e.to_starboard > 0
    )
      expect(m.data.dimensions).toEqual({
        bow: e.to_bow,
        stern: e.to_stern,
        port: e.to_port,
        starboard: e.to_starboard,
      });
  }
  expect(parseAis(raw("navigation-aid")).data.name).toBe(
    "TEST NAVIGATION AID EXTENDED",
  );
  expect(parseAis(raw("navigation-sentinels")).data.rot).toBeNull();
  expect(parseAis(raw("unavailable-position")).data.navStatus).toBeNull();
  expect(parseAis(raw("static-voyage")).data.eta).toEqual({
    month: 12,
    day: 15,
    hour: 14,
    minute: 30,
  });
  expect(parseAis(raw("static-unavailable")).data.eta).toBeNull();
  expect(parseAis(raw("base-station")).data.utcDate).toBe(
    "2026-12-07T12:34:56.000Z",
  );
});
it("preserves unknown messages and rejects truncated payloads without inventing fields", () => {
  const unknown = raw("class-a-1");
  unknown.hex = "FC" + unknown.hex.slice(2);
  const m = parseAis(unknown);
  expect(m.supported).toBe(false);
  expect(m.data).toEqual({});
  expect(m.hex).toBe(unknown.hex);
  const short = raw("static-voyage");
  short.hex = short.hex.slice(0, 42);
  short.bits = 168;
  expect(parseAis(short).valid).toBe(false);
});
it("merges type 24 parts independently, retains field timestamps, expires current values and bounds history", () => {
  const t = new VesselTracker({
    ...aisDefaults,
    positionSeconds: 30,
    staticSeconds: 60,
    expireSeconds: 100,
  });
  t.ingest(parseAis(raw("static-b", 0)));
  t.ingest(parseAis(raw("static-a", 5)));
  t.ingest(parseAis(raw("class-b-18", 10)));
  let v = t.snapshot(10)[0];
  expect(v.messages).toBe(3);
  expect(aisField(v, "name", 10, t.options)).toBe("SPECTRUM CLASS B");
  expect(aisField(v, "callsign", 10, t.options)).toBe("WXY9876");
  expect(v.fields.name.at).toBe(5);
  expect(aisPosition(v, 10, t.options)).toBeDefined();
  expect(aisPosition(v, 41, t.options)).toBeUndefined();
  expect(aisField(v, "callsign", 61, t.options)).toBeUndefined();
  expect(aisField(v, "name", 61, t.options)).toBe("SPECTRUM CLASS B");
  t.ingest(parseAis(raw("static-a", 20)));
  expect(t.snapshot(20)[0].fields.callsign.at).toBe(0);
  expect(t.snapshot(121)).toEqual([]);
  for (let i = 0; i < 300; i++) {
    const m = parseAis(raw("class-a-1", i));
    m.data.position = { lat: 46 + i * 0.00001, lon: -92 };
    t.ingest(m);
  }
  v = t.snapshot(299)[0];
  expect(v.trail.length).toBeLessThanOrEqual(256);
  expect(v.recent.length).toBe(8);
  expect(t.messages).toHaveLength(128);
  const unavailable = parseAis(raw("unavailable-position", 300));
  unavailable.mmsi = v.mmsi;
  t.ingest(unavailable);
  expect(aisPosition(t.snapshot(300)[0], 300, t.options)).toBeUndefined();
  t.discontinuity();
  expect(t.snapshot(301)[0].trail).toEqual([]);
});
it("keeps entity types separate and never plots an unavailable or fabricated position", () => {
  const t = new VesselTracker(aisDefaults);
  for (const name of [
    "class-a-1",
    "class-b-18",
    "base-station",
    "sar-aircraft",
    "navigation-aid",
    "unavailable-position",
  ])
    t.ingest(parseAis(raw(name)));
  const vessels = t.snapshot(0);
  expect(new Set(vessels.map((v) => v.kind))).toEqual(
    new Set(["ship", "base", "sar", "aid"]),
  );
  expect(vessels.filter((v) => aisPosition(v, 0, aisDefaults))).toHaveLength(5);
});
it("exports bounded NMEA sentences with proper fragmentation, fill bits and checksums", () => {
  for (const v of reference.vectors) {
    const frame = raw(v.name),
      sentences = aisNmea(frame, 23);
    if (v.name === "static-voyage") expect(sentences.length).toBe(2);
    let bits = "";
    for (let i = 0; i < sentences.length; i++) {
      const line = sentences[i];
      expect(line.length + 2).toBeLessThanOrEqual(82);
      const [body, sum] = line.slice(1).split("*");
      expect([...body].reduce((x, c) => x ^ c.charCodeAt(0), 0)).toBe(
        parseInt(sum, 16),
      );
      const fields = body.split(",");
      expect(fields[4]).toBe(frame.channel);
      if (i < sentences.length - 1) expect(fields[6]).toBe("0");
      for (const c of fields[5]) {
        let x = c.charCodeAt(0) - 48;
        if (x > 40) x -= 8;
        bits += x.toString(2).padStart(6, "0");
      }
      if (i === sentences.length - 1 && Number(fields[6]))
        bits = bits.slice(0, -Number(fields[6]));
    }
    expect(bits.length).toBe(frame.bits);
    expect(
      bits
        .match(/.{8}/g)
        ?.map((x) => parseInt(x, 2).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase(),
    ).toBe(frame.hex);
  }
});
it("uses fixed AIS frequencies, validates coverage and imports variable-rate SigMF metadata", async () => {
  const s = {
    ...defaults,
    decoder: "ais" as const,
    center: AIS_CENTER,
    channel: AIS_CENTER,
    bandwidth: 75000,
  };
  expect(() => validateSettings(s)).not.toThrow();
  expect(() =>
    validateSourceDecoder(s, {
      ...sourceDefaults("spyserver"),
      nativeRate: 80000,
    }),
  ).toThrow(/96 kSPS/);
  expect(moveCenter(s, AIS_CENTER - 100000).channel).toBe(AIS_CENTER);
  expect(() =>
    validateSettings({ ...s, sampleRate: 62500, span: 50000 }),
  ).toThrow(/96/);
  expect(() => validateAis({ ...aisDefaults, expireSeconds: 0 })).toThrow();
  const file = new File([new Uint8Array(4096)], "ais.cs16"),
    meta = new File(
      [
        JSON.stringify({
          global: {
            "core:datatype": "ci16_le",
            "core:sample_rate": 250000,
            "core:hw": "SDRangel reference",
          },
          captures: [
            {
              "core:frequency": AIS_CENTER,
              "core:sample_start": 0,
              "core:datetime": "2021-05-04T11:30:31Z",
            },
          ],
        }),
      ],
      "ais.sigmf-meta",
    );
  const request = await inspectCu8Replay(file, meta, s);
  expect(request.source.format).toBe("cs16");
  expect(request.source.sampleRate).toBe(250000);
  expect(request.source.metadata).toHaveProperty(
    "global.core:hw",
    "SDRangel reference",
  );
  expect(() => validateSettings(request.settings)).not.toThrow();
});
