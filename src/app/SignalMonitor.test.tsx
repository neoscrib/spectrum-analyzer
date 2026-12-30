// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {SignalMonitor} from "./SignalMonitor";
import {mountAnalyzer} from "../test/AnalyzerHarness";

it("shows clipping alarms only on an active sample stream", () => {
  const ui = mountAnalyzer(<SignalMonitor />);
  const {model} = ui;
  act(() =>
    model().signals.setMetrics({
      ...model().signals.metrics,
      clipping: 2.5,
      samples: 65536
    })
  );
  expect(ui.queryByText("2.50")).toBeNull();
  act(() => model().hardware.setSource("live"));
  expect(ui.getByText("2.50").classList.contains("warning-text")).toBe(true);
});
