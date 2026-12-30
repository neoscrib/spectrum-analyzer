// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {initialSearch} from "../find-frequency/workflow";
import {SearchResults} from "./SearchResults";

it("reports tuner-relative peaks as possible artifacts and forwards the selected candidate", () => {
  const c = {
    id: 1,
    frequency: 433920000,
    low: 433910000,
    high: 433930000,
    bandwidth: 20000,
    riseDb: 21,
    score: 8,
    visits: 5,
    activeVisits: 4,
    triggerHits: 3,
    triggerTrials: 5,
    idleHits: 0,
    idleTrials: 5,
    stableFrequency: false,
    confirmed: false
  };
  const tuneCandidate = vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined);
  const ui = render(
    <SearchResults
      state={{...initialSearch, candidates: [c]}}
      tuneCandidate={tuneCandidate}
      settings={defaults}
      live
      searching={false}
      ending={false}
      runner={{current: null}}
    />
  );
  expect(ui.getByText(/may be an artifact/)).toBeTruthy();
  fireEvent.click(ui.getByText(/Use frequency/));
  expect(tuneCandidate).toHaveBeenCalledWith(c);
});
