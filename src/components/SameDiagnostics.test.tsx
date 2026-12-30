// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {batch, alertRecord} from "../same/same.fixture";
import {SameDiagnostics} from "./SameDiagnostics";

it("separates retained messages from per-stream audio timing", () => {
  const ui = render(
    <SameDiagnostics
      records={[alertRecord()]}
      diagnostics={{NFM: {...batch(), processingMs: 1.253}}}
    />
  );
  expect(ui.getByText(/1 parsed/)).toBeTruthy();
  expect(ui.getByText(/NFM · 24000 Hz audio · 1.25 ms/)).toBeTruthy();
});
