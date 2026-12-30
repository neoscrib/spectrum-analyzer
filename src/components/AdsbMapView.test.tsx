// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {plane} from "../test/tracking";
import {defaults} from "../model";

import {AdsbMapView} from "./AdsbMapView";

vi.mock("./AdsbMap", () => ({
  AdsbMap: ({
    tiles,
    selected,
    fit
  }: {
    tiles: boolean;
    selected: string;
    fit: number;
  }) => [selected, tiles, fit].join(":")
}));
it("forwards tile and fit controls while retaining aircraft selection", () => {
  const ui = render(
    <AdsbMapView
      aircraft={[plane]}
      now={2}
      settings={defaults}
      selected={plane.id}
      select={() => {}}
    />
  );
  expect(ui.getByText("flight:true:0")).toBeTruthy();
  fireEvent.click(ui.getByLabelText("OpenStreetMap tiles"));
  fireEvent.click(ui.getByText("Fit aircraft"));
  expect(ui.getByText("flight:false:1")).toBeTruthy();
});
