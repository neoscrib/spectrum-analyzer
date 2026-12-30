import {it, expect} from "vitest";
import {policyBitmap, mergeAliases} from "./model";
import {rule} from "./p25.fixture";

it("listens to all 65,535 nonzero IDs by default, with exact/range exceptions", () => {
  const bitmap = policyBitmap({
    defaultListen: true,
    rules: [rule(1, false, 100), rule(50, true), rule(65535, false)]
  });
  expect(bitmap[0]).toBe(0);
  expect(bitmap[1]).toBe(0);
  expect(bitmap[50]).toBe(1);
  expect(bitmap[101]).toBe(1);
  expect(bitmap[65535]).toBe(0);
});

it("preserves custom aliases and listen settings during API refresh, but applies explicit imports", () => {
  const original = rule(6620, false);
  expect(
    mergeAliases(
      [original],
      [{...rule(6620), name: "Directory", origin: "radioreference"}]
    )
  ).toEqual([original]);
  const imported = {
    ...rule(6620, true),
    name: "Imported",
    origin: "import" as const
  };
  expect(mergeAliases([original], [imported])).toEqual([imported]);
  expect(
    mergeAliases([original], [{...rule(6620), name: "Edited"}])[0]
  ).toMatchObject({name: "Edited", listen: false});
});
