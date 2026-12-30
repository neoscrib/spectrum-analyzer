// @vitest-environment jsdom
import {expect, it} from "vitest";
import {renderHook} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {grant} from "../p25/p25.fixture";
import {useP25History} from "./useP25History";

const control = 851125000;
const config = newSite(control);
const first = {status: null, events: [grant, {...grant, time: 2}]};
const second = {status: null, events: []};
it("counts grants independently from consolidated calls and resets history for a new session", () => {
  const {result, rerender} = renderHook(
    ({generation}) =>
      useP25History({
        config,
        test: true,
        legacy: false,
        generation,
        feed: generation === 1 ? first : second
      }),
    {initialProps: {generation: 1}}
  );
  expect(result.current.seen[0]?.count).toBe(2);
  expect(result.current.recentCalls).toHaveLength(1);
  rerender({generation: 2});
  expect(result.current.recentCalls).toEqual([]);
});
