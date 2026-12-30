// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {renderHook, waitFor} from "@testing-library/react";
import {changeSchedule, useSchedules, type Schedule} from "./schedules";
import {defaults} from "../model";
import "fake-indexeddb/auto";

it("allows only one tab to claim a new recording schedule version", async () => {
  const schedule: Schedule = {
    id: "weather",
    name: "NOAA",
    kind: "wav",
    interval: {start: "2026-12-23T12:00:00Z", seconds: 60, every: 1},
    cursor: 0,
    version: 0,
    paused: false,
    generated: false,
    monitor: null,
    settings: defaults
  };
  const claims = await Promise.all([
    changeSchedule(schedule),
    changeSchedule(schedule)
  ]);
  expect(claims.filter(Boolean)).toHaveLength(1);
  expect(await changeSchedule(schedule, true)).toBeUndefined();
  expect(await changeSchedule({...schedule, version: 1}, true)).toMatchObject({
    version: 2
  });
});

it("closes a pending database open without querying schedules after unmount", async () => {
  const read = vi.spyOn(IDBObjectStore.prototype, "getAll");
  const close = vi.spyOn(IDBDatabase.prototype, "close");
  try {
    const {unmount} = renderHook(() =>
      useSchedules(null, async () => "unused")
    );
    unmount();
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(read).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
    close.mockRestore();
  }
});
