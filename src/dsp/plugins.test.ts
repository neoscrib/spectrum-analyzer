import {expect, it} from "vitest";
import {createDecoder} from "./plugins";
import {defaults} from "../model";

it("leaves spectrum-only mode without a decoder instance", async () => {
  expect(
    await createDecoder(
      {...defaults, decoder: "none"},
      {defaultListen: true, rules: []},
      null
    )
  ).toBeUndefined();
});
