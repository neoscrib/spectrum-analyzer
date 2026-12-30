import {required} from "../required.ts";
import {it, expect} from "vitest";
import {headerPrefix, parseSame, parseLocation} from "./parse";
import {SameHistory} from "./history";
import {TEST_HEADER, NWS_REFERENCE_HEADER} from "./fixtures";
import {reference, batch} from "./same.fixture";

it("parses the published NWS Appendix A.3.2 vector", () => {
  const h = parseSame(NWS_REFERENCE_HEADER, new Date("2005-06-08T18:30Z"));
  expect(h.locations.map((l) => l.county)).toEqual([
    "Wood County",
    "Fulton County",
    "Henry County"
  ]);
  expect(required(h.locations[2]).subdivision).toBe("Northwest");
  expect(h.issued).toBe("2005-06-08T18:29:00.000Z");
  expect(h.expires).toBe("2005-06-08T18:59:00.000Z");
});

it("parses all transmitted fields, multiple areas and geographic subdivisions", () => {
  const h = parseSame(TEST_HEADER, reference);
  expect(h.eventName).toBe("Required Weekly Test");
  expect(h.category).toBe("test");
  expect(h.originatorName).toBe("National Weather Service");
  expect(h.sender).toBe("TEST    ");
  expect(h.locations.map((l) => l.county)).toEqual([
    "Kanabec County",
    "Mille Lacs County"
  ]);
  expect(h.issued).toBe("2026-11-24T18:30:00.000Z");
  expect(h.expires).toBe("2026-11-24T19:00:00.000Z");
  expect(parseLocation("127065").name).toContain("Northwest");
});

it("retains unknown codes without invented severity or place names", () => {
  const h = parseSame(
    TEST_HEADER.replace("-RWT-", "-XYW-").replace("027065", "099999"),
    reference
  );
  expect(h.event).toBe("XYW");
  expect(h.category).toBe("unknown");
  expect(required(h.locations[0]).known).toBe(false);
  expect(required(h.locations[0]).code).toBe("099999");
  expect(parseLocation("000000").name).toBe("Nationwide");
  expect(parseLocation("027000").name).toContain("Entire Minnesota");
});

it("infers the nearest valid year and expires across midnight/year boundaries", () => {
  const h = parseSame(
    TEST_HEADER.replace("3281830", "3652350"),
    new Date("2027-01-01T00:01:00Z")
  );
  expect(h.issued).toBe("2026-12-31T23:50:00.000Z");
  expect(h.expires).toBe("2027-01-01T00:20:00.000Z");
  expect(() =>
    parseSame(TEST_HEADER.replace("3281830", "3661830"), reference)
  ).toThrow(/issue day/i);
  expect(
    parseSame(
      TEST_HEADER.replace("3281830", "3661830"),
      new Date("2025-01-01T00:00Z")
    ).inferredYear
  ).toBe(2024);
});

it.each([
  TEST_HEADER.slice(0, -1),
  TEST_HEADER.replace("+0030", "+0010"),
  TEST_HEADER.replace("+0030", "+0160"),
  TEST_HEADER.replace("3281830", "0001830"),
  TEST_HEADER.replace("3281830", "3282460"),
  "ZCZC-WXR-TOR-027065",
  "ordinary speech"
])("rejects malformed or incomplete fields: %s", (raw) =>
  expect(() => parseSame(raw, reference)).toThrow(
    /SAME header|UTC issue|purge interval/i
  )
);

it("bounds the number of areas and requires six digits per area before accepting the header prefix", () => {
  const many = Array<string>(31).fill("027065").join("-");
  const header = (codes: string) => TEST_HEADER.replace("027065-027095", codes);
  expect(headerPrefix(header(many))).toBe(header(many));
  for (const codes of [
    many + "-027095",
    "027065--027095",
    "02706-5027095",
    "027065-"
  ]) {
    expect(headerPrefix(header(codes))).toBeUndefined();
    expect(() => parseSame(header(codes), reference)).toThrow(
      /malformed SAME header/
    );
  }
});

it("recognizes a complete header before carrier-loss noise, preserving raw evidence", () => {
  const history = new SameHistory();
  history.ingest(
    batch({
      kind: "burst",
      raw: TEST_HEADER + "\0\0",
      bytes: [],
      seconds: 2
    }),
    reference
  );
  expect(headerPrefix(TEST_HEADER + "noise")).toBe(TEST_HEADER);
  expect(required(history.records[0]).header?.raw).toBe(TEST_HEADER);
  expect(required(history.records[0]).raw).toEqual([TEST_HEADER + "\0\0"]);
  expect(required(history.records[0]).verification).toBe("single");
});
