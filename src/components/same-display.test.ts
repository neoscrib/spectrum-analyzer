import {expect, it} from "vitest";
import {verified} from "./same-display";

it("keeps recovered alerts distinct from unconfirmed single headers", () => {
  expect(verified({verification: "recovered"})).toContain("Recovered");
  expect(verified({verification: "single"})).toContain("unconfirmed");
  expect(verified({verification: "agreed"})).toContain("agree");
});
