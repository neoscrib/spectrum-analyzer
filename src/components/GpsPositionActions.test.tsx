// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {fix, batch} from "../gps/model.fixture";
import {GpsPositionActions} from "./GpsPositionActions";

it("lets operators copy polar coordinates even where tiles are unavailable", async () => {
  const ui = render(
    <GpsPositionActions
      active
      batch={{...batch, fix: {...fix, latitude: 89}}}
    />
  );
  expect(ui.getByText("Show map").closest("button")).toHaveProperty(
    "disabled",
    true
  );
  fireEvent.click(ui.getByText("Copy coordinates"));
  expect(await ui.findByLabelText("Coordinates to copy")).toHaveProperty(
    "value",
    expect.stringContaining("89.000000")
  );
});
