// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {voice, batch} from "../dmr/model.fixture";
import {DEFAULT_P25_MIX} from "../p25/audio";
import {DmrNowPlaying} from "./DmrNowPlaying";

it("marks protected traffic and removes a completed call from active slots", () => {
  const view = (End: boolean) => (
    <DmrNowPlaying
      active
      calls={[{...voice, End, Suppression: "protected"}]}
      batch={batch}
      playing
      mix={DEFAULT_P25_MIX}
      setMix={vi.fn<() => void>()}
      nameOf={String}
      state={() => "protected"}
      names={{}}
    />
  );
  const ui = render(view(false));
  expect(ui.getByText("Protected")).toBeTruthy();
  ui.rerender(view(true));
  expect(ui.queryByText("Protected")).toBeNull();
});
