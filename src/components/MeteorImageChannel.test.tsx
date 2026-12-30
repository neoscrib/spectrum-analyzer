// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {strip, context} from "../test/meteor";
import {MeteorImageChannel} from "./MeteorImageChannel";

it("renders raw grayscale pixels and zooms without changing image samples", () => {
  const ui = render(<MeteorImageChannel image={strip} />);
  expect(
    Array.from(context.putImageData.mock.calls[0]?.[0].data ?? [])
  ).toEqual([45, 45, 45, 255, 200, 200, 200, 255]);
  fireEvent.change(ui.getByLabelText("Satellite image zoom"), {
    target: {value: "2"}
  });
  expect(ui.getByLabelText("Decoded satellite image APID 64").style.width).toBe(
    "4px"
  );
  expect([...strip.pixels]).toEqual([45, 200]);
});
