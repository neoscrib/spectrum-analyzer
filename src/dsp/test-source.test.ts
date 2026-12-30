import {expect, it} from "vitest";
import {createTestSource} from "./test-source";

it("starts a repeatable, noise-only Meteor demo from an independent source", async () => {
  const a = await createTestSource("meteor");
  const b = await createTestSource("meteor");
  const data = a.process(137750000, 512);
  expect(data).toEqual(b.process(137750000, 512));
  expect(data.every((v) => v >= 125 && v <= 131)).toBe(true);
  expect(data).not.toEqual(a.process(137750000, 512));
});
