// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {peak, batch} from "../gps/model.fixture";
import {GpsSatellites} from "./GpsSatellites";

it("separates acquisition detections, rejections and in-progress PRNs from tracking locks", () => {
  const ui = render(
    <GpsSatellites
      results={[peak, {...peak, prn: 5, accepted: false}]}
      channels={[]}
      batch={batch}
      l2={false}
    />
  );
  expect(ui.getByText("G05").closest("tr")?.textContent).toContain("Rejected");
  expect(ui.getByText("G12").closest("tr")?.textContent).toContain("Detected");
  expect(ui.getByText("G13").closest("tr")?.textContent).toContain("Searching");
});
