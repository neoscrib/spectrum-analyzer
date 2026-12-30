// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {batch} from "../dmr/model.fixture";
import {DmrExports} from "./DmrExports";

it("requires IP frames and coordinates independently before enabling downloads", () => {
  const ui = render(<DmrExports b={batch} labels={{}} />);
  expect(ui.getByText("Export IP PCAP")).toHaveProperty("disabled", false);
  ui.rerender(<DmrExports b={{...batch, events: []}} labels={{}} />);
  expect(ui.getByText("Export IP PCAP")).toHaveProperty("disabled", true);
  expect(ui.getByText("Export fleet GeoJSON")).toHaveProperty(
    "disabled",
    false
  );
});
