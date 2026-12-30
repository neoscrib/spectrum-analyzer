// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {alertRecord} from "../same/same.fixture";
import {SameAlertHistory} from "./SameAlertHistory";

it("filters retained weekly tests without discarding them", () => {
  const ui = render(
    <SameAlertHistory
      records={[alertRecord()]}
      expanded
      setExpanded={vi.fn<() => void>()}
    />
  );
  const field = ui.getByLabelText("SAME event filter");
  fireEvent.change(field, {target: {value: "TOR"}});
  expect(ui.queryByText("Decoded header")).toBeNull();
  fireEvent.change(field, {target: {value: "RWT"}});
  expect(ui.getByText("Decoded header")).toBeTruthy();
});
