// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {peak, batch} from "../gps/model.fixture";
import {GpsCorrelationEvidence} from "./GpsCorrelationEvidence";

it("lets the operator compare rejected PRNs with accepted searches", () => {
  const ui = render(
    <GpsCorrelationEvidence
      results={[peak, {...peak, prn: 21, accepted: false}]}
      channels={[]}
      batch={batch}
      l2={false}
    />
  );
  fireEvent.change(ui.getByLabelText("GPS correlation PRN"), {
    target: {value: "21"}
  });
  expect(ui.getByRole("img", {name: /PRN 21/})).toBeTruthy();
  expect(ui.getByText(/G21 · rejected/)).toBeTruthy();
});
