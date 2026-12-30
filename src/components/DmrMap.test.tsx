// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import "../test/map";
import {DmrMap} from "./DmrMap";

it("disables range rings without a receiver and unmounts a hidden map", () => {
  const ui = render(
    <DmrMap
      fleet={[]}
      labels={{}}
      o={defaults.dmr}
      chosen={undefined}
      setSelected={vi.fn<() => void>()}
    />
  );
  expect(ui.getByLabelText("DMR fleet map")).toBeTruthy();
  expect(ui.getByLabelText(/Range rings/)).toHaveProperty("disabled", true);
  fireEvent.click(ui.getByLabelText("Show map"));
  expect(ui.queryByLabelText("DMR fleet map")).toBeNull();
});
