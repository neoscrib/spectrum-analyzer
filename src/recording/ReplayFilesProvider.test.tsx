// @vitest-environment jsdom
import {expect, it} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {useReplayFiles} from "./useReplayFiles";
import {ReplayFilesProvider} from "./ReplayFilesProvider";

it("updates replay options without replacing the chosen file handle", () => {
  const {result} = renderHook(() => useReplayFiles(), {
    wrapper: ReplayFilesProvider
  });
  const file = new File(["IQ"], "pass.cu8");
  act(() => result.current.update({file}));
  act(() => result.current.update({fast: true}));
  expect(result.current.files.file).toBe(file);
  expect(result.current.files.fast).toBe(true);
});
