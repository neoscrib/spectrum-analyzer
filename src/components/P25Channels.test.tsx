// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {P25Channels} from "./P25Channels";

it("renders secondary channels even when the uplink has not been resolved", () => {
  const ui = render(
    <P25Channels
      primary={{id: 331, downlink: 853075000, uplink: 808075000}}
      secondary={[{id: 459, downlink: 853875000, uplink: null}]}
    />
  );
  const row = ui.getByText("Secondary").closest("tr");
  expect(row?.textContent).toContain("0-459");
  expect(row?.textContent).toContain("853.875000");
  expect(row?.textContent).toContain("Unresolved");
  expect(ui.getByTitle("808075000 Hz")).toBeTruthy();
});
