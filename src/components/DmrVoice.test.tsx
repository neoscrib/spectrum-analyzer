// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {batch, voice} from "../dmr/model.fixture";
import {DmrVoice} from "./DmrVoice";

it("restores talkgroup listening preferences without mixing a protected transmission", () => {
  localStorage.setItem(
    "spectrum.dmr.voice.v1",
    JSON.stringify({defaultListen: false, listen: {42: true}})
  );
  const onControls = vi.fn<() => void>();
  const ui = render(
    <DmrVoice
      batch={{...batch, calls: [{...voice, Suppression: "privacy"}]}}
      playing
      active
      labels={{}}
      onLabels={vi.fn<(labels: Record<string, string>) => void>()}
      onControls={onControls}
    />
  );
  expect(onControls).toHaveBeenCalledWith(
    expect.objectContaining({defaultListen: false, listen: {42: true}})
  );
  expect(ui.getAllByText(/Privacy indicated/).length).toBeGreaterThan(0);
  localStorage.removeItem("spectrum.dmr.voice.v1");
});
