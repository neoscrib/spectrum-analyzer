import {expect, it, vi} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {ship} from "../test/tracking";
import {aisDefaults} from "../ais/model";
import type {MapEntity} from "./TrackingMap";
import {AisMap} from "./AisMap";

vi.mock("./TrackingMap", () => ({
  TrackingMap: ({entities}: {entities: MapEntity[]}) =>
    entities.map((e) => e.label).join(",")
}));
it("omits vessels lacking a current fix without losing the vessel list", () => {
  const view = {
    rows: [ship],
    field: () => undefined,
    location: () => ship.position
  };
  const html = (visible: boolean) =>
    renderToStaticMarkup(
      <AisMap
        selected={null}
        setSelected={() => {}}
        o={aisDefaults}
        now={8}
        view={visible ? view : {...view, location: () => undefined}}
      />
    );
  expect(html(true)).toContain(ship.mmsi);
  expect(html(false)).not.toContain(ship.mmsi);
});
