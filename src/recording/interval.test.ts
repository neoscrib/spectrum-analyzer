import {describe, expect, it} from "vitest";
import {defaults} from "../model";
import {
  parseInterval,
  formatInterval,
  localStamp,
  occurrence,
  seek
} from "./interval";
import {due, nextTime, type Schedule} from "./schedules";

const date = (spec: string, n: number) =>
  new Date(occurrence(parseInterval(spec), n)).toISOString();
describe("recording intervals", () => {
  it("keeps recording length independent of cadence and counts the first start", () => {
    const s = "R4/2027-01-06T11:00:00-06:00/PT15M/F1W";
    const i = parseInterval(s);
    expect(formatInterval(i)).toBe(s);
    expect(i.seconds).toBe(900);
    expect(date(s, 3)).toBe("2027-01-27T17:00:00.000Z");
    expect(occurrence(i, 4)).toBe(Infinity);
    expect(occurrence(parseInterval("2027-01-06T11:00Z/PT15M"), 1)).toBe(
      Infinity
    );
  });
  it("keeps original wall time across calendar days and uses elapsed hours for hourly rules", () => {
    const i = parseInterval("R/2027-03-13T11:00:00/PT1H/F1D");
    expect(localStamp(new Date(occurrence(i, 1)))).toEqual(
      "2027-03-14T11:00:00"
    );
    const h = parseInterval("R/2027-03-13T11:00:00/PT1H/F24H");
    expect(occurrence(h, 1) - occurrence(h, 0)).toBe(86400000);
  });
  it("anchors weeks to Monday even when the start is midweek", () => {
    const s = "R/2027-01-06T11:00Z/PT1M/F2WL{1,3,5}KN";
    expect([0, 1, 2, 3, 4].map((n) => date(s, n).slice(0, 10))).toEqual([
      "2027-01-06",
      "2027-01-08",
      "2027-01-18",
      "2027-01-20",
      "2027-01-22"
    ]);
  });
  it("clamps month end without drifting and handles leap years", () => {
    const s = "R/2028-01-31T07:00:00Z/PT2H3M4S/F1M";
    expect(date(s, 1)).toContain("2028-02-29");
    expect(date(s, 2)).toContain("2028-03-31");
    expect(date("R/2028-02-29T11:00Z/PT5S/F1Y", 1)).toContain("2029-02-28");
  });
  it.each([
    "2027-02-29T01:00Z/PT1M",
    "R0/2027-01-01T11:00Z/PT5M/F1D",
    "R/2027-01-01T11:00Z/PT15M",
    "2027-01-01T11:00Z/PT1H/F1D",
    "R/2027-01-01T11:00Z/PT1H/F300S",
    "2027-01-01T11:00Z/PT0S",
    "R/2027-01-01T11:00Z/PT5M/F1WL{2,3}KN",
    "*/10 * * * *"
  ])("rejects invalid or ambiguous %s", (s) =>
    expect(() => parseInterval(s)).toThrow(
      /repeat interval|duration|occurrence count|local date|start\/PT15M|Weekly days/i
    )
  );
  it("advances past millions of missed starts without a catch-up burst", () => {
    const interval = parseInterval("R/2020-01-01T00:00Z/PT1S/F3S");
    const now = Date.parse("2027-01-01T00:00:00Z");
    expect(occurrence(interval, seek(interval, 0, now))).toBe(now);
    const plan: Schedule = {
      id: "s",
      version: 1,
      monitor: null,
      settings: defaults,
      generated: false,
      name: "A",
      paused: false,
      kind: "wav",
      interval,
      cursor: 0
    };
    const skipped = due(plan, now, false)!;
    expect(skipped.last?.status).toContain("Missed");
    expect(nextTime(skipped)).toBe(now);
    expect(due(skipped, now, false)).toBeUndefined();
    expect(due({...skipped, paused: true}, now, true)).toBeUndefined();
    const started = due(skipped, now + 250, true)!;
    expect(started.last?.running).toBe(true);
    expect(nextTime(started)).toBe(now + 3000);
    expect(due(started, now + 500, true)).toBeUndefined();
  });
});
