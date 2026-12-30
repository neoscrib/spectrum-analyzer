// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {RdsPanel} from "./RdsPanel";

it("collapses RDS by default and offers region selection on demand", () => {
  const ui = render(
    <RdsPanel
      active
      enabled
      disabled={false}
      onEnabledChange={() => {}}
      test
      status={null}
    />
  );
  const toggle = ui.getByRole("button", {name: "RDS / RBDS"});
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(
    ui.getByRole("combobox", {name: "RDS program type region"})
  ).toBeTruthy();
});
