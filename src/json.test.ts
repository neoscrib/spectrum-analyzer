import {expect, it} from "vitest";
import {parseRecord, isRecord, isList, finite} from "./json";

it("rejects scalar and array envelopes while retaining unknown nested fields for validation", () => {
  expect(() => parseRecord("null")).toThrow("Expected a JSON object");
  expect(() => parseRecord("[1]")).toThrow("Expected a JSON object");
  const data = parseRecord('{"list":[{"v":0}],"text":"0"}');
  expect(isList(data.list)).toBe(true);
  expect(isRecord(data.list)).toBe(false);
  expect(finite(data.text)).toBe(false);
  expect(finite(0)).toBe(true);
  expect(finite(Infinity)).toBe(false);
});
