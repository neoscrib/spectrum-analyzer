// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {defaults} from "../model";

import {useScheduleEditor} from "./useScheduleEditor";

it("blocks an invalid ISO interval before writing the schedule", async () => {
  const save = vi.fn<() => Promise<void>>();
  const {result} = renderHook(() =>
    useScheduleEditor({
      plan: undefined,
      target: {settings: defaults, monitor: null, generated: false},
      initial: "wav",
      seconds: 20,
      initialFolder: undefined,
      opus: false,
      format: "cu8",
      save,
      close: () => {}
    })
  );
  act(() => result.current.changeMode(true));
  act(() => result.current.setSpec("not-a-time"));
  await act(async () => {
    await result.current.submit();
  });
  expect(result.current.error).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});
