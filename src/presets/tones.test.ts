import {it, expect} from "vitest";
import {matchesTone} from "./model";

it("matches measured CTCSS float precision and equivalent DCS polarities", () => {
  expect(
    matchesTone({type: "ctcss", hz: 162.2}, {ctcss: 162.199996948242, dcs: []})
  ).toBe(true);
  expect(matchesTone({type: "ctcss", hz: 162.2}, {ctcss: 167.9, dcs: []})).toBe(
    false
  );
  expect(
    matchesTone(
      {type: "dcs", code: "047", inverted: true},
      {
        ctcss: null,
        dcs: [
          {code: "023", inverted: false},
          {code: "047", inverted: true}
        ]
      }
    )
  ).toBe(true);
});
