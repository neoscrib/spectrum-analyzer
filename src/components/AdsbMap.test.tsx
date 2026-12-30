import {expect, it, vi} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {plane} from "../test/tracking";
import type {MapEntity} from "./TrackingMap";
import {AdsbMap} from "./AdsbMap";

vi.mock("./TrackingMap", () => ({
  TrackingMap: ({entities}: {entities: MapEntity[]}) =>
    entities.map((e) => e.label).join(",")
}));
it("drops positions after the fifteen second map lifetime", () => {
  const view = (now: number) =>
    renderToStaticMarkup(
      <AdsbMap
        aircraft={[plane]}
        now={now}
        selected={null}
        receiver={null}
        onSelect={() => {}}
        tiles={false}
        rings={false}
        follow={false}
        trailSeconds={120}
        fit={0}
      />
    );
  expect(view(17)).toContain("DEMO");
  expect(view(18)).not.toContain("DEMO");
});
