// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {batch} from "../gps/model.fixture";
import {GpsSky} from "./GpsSky";

it("places a satellite at 45 degrees elevation halfway to the eastern horizon", () => {
  const ui = render(<GpsSky batch={batch} />);
  const symbol = ui.getByText("G07").previousElementSibling;
  expect(symbol?.getAttribute("cx")).toBe("140");
  expect(symbol?.getAttribute("cy")).toBe("100");
});
