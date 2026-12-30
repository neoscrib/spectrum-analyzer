// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {defaults} from "../model";

import {useMeteorReplay} from "./useMeteorReplay";

it("stops a mismatched metadata and IQ pair before inspecting or decoding samples", async () => {
  const setError = vi.fn<() => void>();
  const onReplay = vi.fn<() => Promise<void>>();
  const {result} = renderHook(() =>
    useMeteorReplay({
      settings: defaults,
      setDraft: vi.fn<() => void>(),
      draft: defaults.meteor,
      setError,
      onReplay
    })
  );
  act(() => {
    result.current.setFile(new File(["iq"], "signal.cu8"));
    result.current.setExpectedBytes(30);
  });
  await act(async () => result.current.startReplay());
  expect(setError).toHaveBeenCalledWith(expect.stringContaining("byte count"));
  expect(result.current.preparing).toBe(false);
  expect(onReplay).not.toHaveBeenCalled();
});
