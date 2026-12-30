// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {context} from "../test/meteor";
import {MeteorConstellation} from "./MeteorConstellation";

it("plots complete I/Q pairs with Q increasing upwards", () => {
  render(<MeteorConstellation data={Float32Array.of(25, 50, 30)} />);
  expect(context.arc).toHaveBeenCalledTimes(1);
  expect(context.arc.mock.calls[0]?.slice(0, 2)).toEqual([85, 70]);
});
