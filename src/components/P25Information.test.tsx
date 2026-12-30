// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {broadcast} from "../p25/p25.fixture";
import {P25Information} from "./P25Information";

it("keeps broadcasts folded and in opcode order across repeated messages", () => {
  const ui = render(
    <P25Information
      events={[
        broadcast(59, "Network"),
        broadcast(58, "Site"),
        broadcast(59, "Network", 2)
      ]}
      generation={1}
      test
      active
    />
  );
  expect(ui.getByText("2 distinct messages").closest("details")?.open).toBe(
    false
  );
  const rows = ui
    .getByLabelText("System broadcast messages")
    .querySelectorAll("tbody tr");
  expect(rows[0]?.textContent).toContain("Site");
  expect(rows[1]?.textContent).toContain("Network");
});
