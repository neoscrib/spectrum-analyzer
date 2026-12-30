import {expect, it} from "vitest";
import {speechModel} from "./models";

it("resolves the selected model and rejects unknown local model identifiers", () => {
  expect(speechModel("base.en").id).toBe("base.en");
  expect(() => speechModel("unknown")).toThrow(/Unknown/);
});
