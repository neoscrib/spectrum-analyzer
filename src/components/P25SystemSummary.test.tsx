// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {P25SystemSummary} from "./P25SystemSummary";

it("renders zero-valued network IDs and does not imply a site connection", () => {
  const ui = render(
    <P25SystemSummary
      information={{
        network: {
          wacn: 0xbee07,
          system: 1039,
          nac: 0x40c,
          lra: 0,
          channel: 331
        },
        site: null,
        primary: null,
        secondary: [],
        neighbors: [],
        bands: [],
        patches: [],
        station: null
      }}
    />
  );
  expect(ui.getByText("BEE07 [781831]")).toBeTruthy();
  expect(ui.getByText("00 [0]")).toBeTruthy();
  expect(ui.getByText("Waiting for site status")).toBeTruthy();
});
