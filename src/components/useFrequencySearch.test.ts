import type {SearchPort} from "../find-frequency/workflow";
import type {Candidate} from "../find-frequency/model";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {defaults} from "../model";
import {sourceDefaults} from "../sources/model";
import {useFrequencySearch} from "./useFrequencySearch";

it("blocks an out-of-range gain before acquiring the receiver", () => {
  const onAcquire = vi.fn<() => SearchPort>();
  const {result} = renderHook(() =>
    useFrequencySearch({
      settings: defaults,
      receiver: sourceDefaults("rtl"),
      live: true,
      onAcquire,
      onCandidates: vi.fn<(c: Candidate[]) => void>(),
      onTune: vi.fn<(c: Candidate) => Promise<void>>(),
      setOpen: vi.fn<() => void>()
    })
  );
  act(() => result.current.setGain(1000));
  act(() => result.current.begin());
  expect(result.current.problem).toMatch(/gain/);
  expect(onAcquire).not.toHaveBeenCalled();
});
