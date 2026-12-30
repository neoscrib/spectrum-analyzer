import {expect, it} from "vitest";
import {date, timestamp} from "./note-time";

it("only the detailed timestamp shows same-day changes", () => {
  const before = new Date(2026, 4, 9, 10, 0);
  const after = new Date(2026, 4, 9, 12, 0);
  expect(date.format(before)).toBe(date.format(after));
  expect(timestamp.format(before)).not.toBe(timestamp.format(after));
});
