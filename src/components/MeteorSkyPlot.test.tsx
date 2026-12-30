// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {MeteorSkyPlot} from "./MeteorSkyPlot";

it("places the eastern horizon at the right edge and hides below-horizon positions", () => {
  const view = (elevation: number) => (
    <MeteorSkyPlot current={{azimuth: 90, range: 1000, elevation}} />
  );
  const ui = render(view(0));
  const point = () => ui.container.querySelector('circle[r="5"]');
  expect(point()?.getAttribute("cx")).toBe("180");
  ui.rerender(view(-1));
  expect(point()).toBeNull();
});
