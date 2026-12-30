// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {PresetHistory} from "./PresetHistory";

it("clears pending observations and persisted history together", () => {
  localStorage.setItem("spectrum-activity-v1", "[]");
  const active = new Map([["a", {id: "a", start: 1}]]);
  const setHistory = vi.fn<() => void>();
  const ui = render(
    <PresetHistory
      history={[]}
      historyRef={{current: []}}
      setHistory={setHistory}
      activeRecords={{current: active}}
    />
  );
  fireEvent.click(ui.getByText("Clear history"));
  expect(setHistory).toHaveBeenCalledWith([]);
  expect(active.size).toBe(0);
  expect(localStorage.getItem("spectrum-activity-v1")).toBeNull();
});
