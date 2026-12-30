// @vitest-environment jsdom
import {expect, it} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {defaults} from "../model";
import {o, batch} from "../dmr/model.fixture";
import {useDmrFleet, readLabels, labelKey} from "./useDmrFleet";

it("persists local fleet labels and filters by them without changing observations", () => {
  const {result} = renderHook(() =>
    useDmrFleet({b: batch, now: o.at, o: defaults.dmr})
  );
  act(() => {
    result.current.saveLabels({[o.id]: "South"});
    result.current.setQuery("SOUTH");
    result.current.setSelected(o.id);
  });
  expect(result.current.chosen).toEqual(o);
  expect(readLabels()).toEqual({[o.id]: "South"});
  act(() => result.current.setQuery("north"));
  expect(result.current.fleet).toHaveLength(0);
  expect(result.current.chosen).toBeUndefined();
  localStorage.removeItem(labelKey);
});
