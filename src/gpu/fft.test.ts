import {expect, it} from "vitest";
import {transformShape} from "./fft";

it("splits transforms into exact row and column radices for the configured workload", () => {
  for (const kind of ["display", "search", "meteor", "multiplex"] as const) {
    const {c, r, n, cb, rb} = transformShape(kind);
    expect(c * r).toBe(n);
    expect(2 ** (cb + rb)).toBe(n);
  }
  expect(transformShape("multiplex", 8192, 4)).toMatchObject({n: 8192, max: 4});
  expect(() => transformShape("multiplex", 4097)).toThrow("dimensions");
});
