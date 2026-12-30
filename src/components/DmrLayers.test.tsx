// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {batch, message} from "../dmr/model.fixture";
import {DmrLayers} from "./DmrLayers";

it("preserves the link, transport and application evidence on a verified report", () => {
  const ui = render(<DmrLayers b={batch} e={message} />);
  const layers = ui.getByTestId("dmr-layers").textContent;
  expect(layers).toContain("Confirmed · SAP 4 IP");
  expect(layers).toContain("IPv4 checksum valid");
  expect(layers).toContain("LRRP");
});
