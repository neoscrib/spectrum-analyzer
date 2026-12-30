// @vitest-environment jsdom
import {expect, it, vi, afterEach} from "vitest";
import {render, fireEvent, act} from "@testing-library/react";
import {airborne} from "../test/tracking";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

import {AdsbPanel} from "./AdsbPanel";

vi.mock("./AdsbMap", () => ({AdsbMap: () => null}));
afterEach(() => {
  vi.useRealTimers();
});
it("drains queued replay snapshots and resets selection at a session boundary", () => {
  vi.useFakeTimers();
  const queue = {current: [airborne]};
  const view = (session: number) => (
    <ReplayFilesProvider>
      <AdsbPanel
        active={false}
        busy={false}
        session={session}
        queue={queue}
        settings={defaults}
        backlog={0}
        onSettings={() => {}}
        onStop={async () => {}}
        onReplay={async () => {}}
        replay={null}
      />
    </ReplayFilesProvider>
  );
  const ui = render(view(1));
  act(() => {
    vi.advanceTimersByTime(500);
  });
  expect(queue.current).toHaveLength(0);
  fireEvent.click(ui.getByText(airborne.aircraft.at(0)?.address ?? "missing"));
  expect(ui.getByLabelText("Selected aircraft details")).toBeTruthy();
  ui.rerender(view(2));
  expect(ui.queryByLabelText("Selected aircraft details")).toBeNull();
  ui.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
