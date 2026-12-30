// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import {batch} from "../gps/model.fixture";
import {GpsStatus} from "./GpsStatus";

it("shows cached orbit counts and the actual startup search order", () => {
  const data = {
    ...batch,
    acquisition: {...batch.acquisition, priorityPrns: [15, 1, 7]}
  };
  const ui = render(
    <GpsStatus
      batch={{
        ...data,
        runtime: {
          engine: "simd",
          restoredEphemerides: 3,
          acquisitionLimited: false,
          acquisitionCells: 24,
          acquisitionBudgetMs: 3
        }
      }}
      active
      l2={false}
      channels={[]}
      settings={defaults}
    />
  );
  expect(ui.getByText(/3 L1 orbits restored/)).toBeTruthy();
  expect(ui.getByText(/15, 1, 7/)).toBeTruthy();
});
