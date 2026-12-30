// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {capture, pwm} from "../ook/model.fixture";
import {OokCaptureDetails} from "./OokCaptureDetails";

it("flags a capture ending on the falling edge and renders the omitted gap as missing", () => {
  const ui = render(
    <OokCaptureDetails
      selected={{...capture, gapLowerBound: false, durations: [500]}}
      options={pwm}
      showBytes
      setShowBytes={vi.fn<() => void>()}
    />
  );
  expect(ui.getByText(/No following low gap/)).toBeTruthy();
  expect(ui.getByRole("cell", {name: "—", hidden: true})).toBeTruthy();
});
