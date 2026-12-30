// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import "../test/map";
import {TrackingMap} from "./TrackingMap";

it("reuses a map for telemetry and releases the Leaflet container on unmount", () => {
  const view = (fit: number) => (
    <TrackingMap
      receiver={null}
      selected={null}
      tiles={false}
      ringDistances={[]}
      follow={false}
      fit={fit}
      label="Receiver"
      entities={[]}
      onSelect={vi.fn<(id: string) => void>()}
    />
  );
  const ui = render(view(0));
  const pane = ui.container.querySelector(".leaflet-map-pane");
  const root = ui.getByLabelText("Receiver");
  expect(pane).toBeTruthy();
  ui.rerender(view(1));
  expect(ui.container.querySelector(".leaflet-map-pane")).toBe(pane);
  expect(root.querySelector(".leaflet-tile")).toBeNull();
  ui.unmount();
  expect(root.querySelector(".leaflet-map-pane")).toBeNull();
});
