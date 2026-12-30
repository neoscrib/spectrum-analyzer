// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import "../test/map";
import {required} from "../required";
import {TrackingMap} from "./TrackingMap";

it("keeps received labels as text and removes expired markers", () => {
  const entity = {
    id: "A",
    label: "<i>A</i>",
    lat: 39,
    lon: -98,
    shape: "ship" as const,
    color: "green",
    trail: []
  };
  const onSelect = vi.fn<() => void>();
  const view = (visible: boolean) => (
    <TrackingMap
      receiver={null}
      selected={null}
      tiles={false}
      ringDistances={[]}
      follow={false}
      fit={0}
      label="Vessels"
      entities={visible ? [entity] : []}
      onSelect={onSelect}
    />
  );
  const ui = render(view(true));
  const marker = required(
    ui.container.querySelector(".leaflet-marker-icon") ?? undefined
  );
  fireEvent.mouseOver(marker);
  expect(ui.getByText(entity.label)).toBeTruthy();
  fireEvent.click(marker);
  expect(onSelect).toHaveBeenCalledWith("A");
  ui.rerender(view(false));
  expect(ui.container.querySelector(".leaflet-marker-icon")).toBeNull();
});
