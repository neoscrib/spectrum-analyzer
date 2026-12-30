import {expect, it} from "vitest";
import {appendTranscript} from "./text";

it("deduplicates exact overlapping words only within a long transmission", () => {
  expect(
    appendTranscript("Engine one, en route.", "En route. Highway 65.", true)
  ).toBe("Engine one, en route. Highway 65.");
  expect(appendTranscript("affirmative", "affirmative", true)).toBe(
    "affirmative affirmative"
  );
  expect(appendTranscript("en route", "en route", false)).toBe(
    "en route en route"
  );
});
