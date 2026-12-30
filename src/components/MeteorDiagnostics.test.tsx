// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import "../test/meteor";
import {MeteorDiagnostics} from "./MeteorDiagnostics";

it("keeps initialized counters distinct from unavailable demodulator telemetry", () => {
  const ui = render(<MeteorDiagnostics status={null} constellation={null} />);
  expect(ui.getByTestId("meteor-frames").textContent).toBe("0 / 0");
  expect(ui.getByTestId("meteor-strips").textContent).toBe("0 / 0");
  expect(ui.getByText("— / —")).toBeTruthy();
});
