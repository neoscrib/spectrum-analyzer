import {required} from "../required.ts";
import {expect, it} from "vitest";
import reference from "./vectors.json";
import {parseAis, aisNmea} from "./parse";
import {raw, expectedFields} from "./ais.fixture";

it.each(reference.vectors)(
  "parses $name against independently encoded pyais fields",
  (v) => {
    const m = parseAis(raw(v.name));
    expect(m.valid).toBe(true);
    expect(m.type).toBe(v.expected.msg_type);
    expect(m.mmsi).toBe(String(v.expected.mmsi));
    expect(m.data).toMatchObject(expectedFields(v.expected));
  }
);

it("reports invalid coordinates and handles special fields and sentinels", () => {
  const invalid = parseAis(raw("invalid-coordinate"));
  expect(invalid.data.position).toBeNull();
  expect(invalid.warnings).toContain("Invalid geographic coordinates");
  expect(parseAis(raw("navigation-aid")).data.name).toBe(
    "TEST NAVIGATION AID EXTENDED"
  );
  expect(parseAis(raw("navigation-sentinels")).data.rot).toBeNull();
  expect(parseAis(raw("unavailable-position")).data.navStatus).toBeNull();
  expect(parseAis(raw("static-voyage")).data.eta).toEqual({
    month: 12,
    day: 15,
    hour: 14,
    minute: 30
  });
  expect(parseAis(raw("static-unavailable")).data.eta).toBeNull();
  expect(parseAis(raw("base-station")).data.utcDate).toBe(
    "2026-12-07T12:34:56.000Z"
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

it("exports bounded NMEA sentences with proper fragmentation, fill bits and checksums", () => {
  expect(aisNmea(raw("static-voyage"), 23)).toHaveLength(2);
  for (const v of reference.vectors) {
    const frame = raw(v.name);
    const sentences = aisNmea(frame, 23);
    for (const line of sentences.slice(0, -1)) {
      expect(required(line.split("*")[0]).split(",")[6]).toBe("0");
    }
    let bits = "";
    for (const [i, line] of sentences.entries()) {
      expect(line.length + 2).toBeLessThanOrEqual(82);
      const [body = "", sum = ""] = line.slice(1).split("*");
      expect(body.split("").reduce((x, c) => x ^ c.charCodeAt(0), 0)).toBe(
        parseInt(sum, 16)
      );
      const fields = body.split(",");
      expect(fields[4]).toBe(frame.channel);
      for (const c of required(fields[5])) {
        let x = c.charCodeAt(0) - 48;
        if (x > 40) {
          x -= 8;
        }
        bits += x.toString(2).padStart(6, "0");
      }
      if (i === sentences.length - 1 && Number(fields[6])) {
        bits = bits.slice(0, -Number(fields[6]));
      }
    }
    expect(bits.length).toBe(frame.bits);
    expect(
      bits
        .match(/.{8}/g)
        ?.map((x) => parseInt(x, 2).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()
    ).toBe(frame.hex);
  }
});
