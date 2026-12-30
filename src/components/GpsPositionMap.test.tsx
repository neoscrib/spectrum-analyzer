// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import "../test/map";
import GpsPositionMap from "./GpsPositionMap";

it("rescales the one-sigma area with a new fix under reduced motion", () => {
  vi.stubGlobal("matchMedia", () => ({matches: true}));
  const view = (radius: number) => (
    <GpsPositionMap
      latitude={45}
      longitude={-93}
      horizontalSigmaM={radius}
      label="Fix"
    />
  );
  const ui = render(view(5));
  const diameter = () =>
    parseFloat(
      ui.container.querySelector<HTMLElement>(".gps-map-uncertainty")?.style
        .width ?? ""
    );
  const start = diameter();
  expect(start).toBeGreaterThan(0);
  ui.rerender(view(10));
  expect(diameter()).toBeCloseTo(2 * start);
});
