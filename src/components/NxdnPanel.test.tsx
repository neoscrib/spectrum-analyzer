// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";
import {NxdnPanel} from "./NxdnPanel";

it("keeps NXDN listening separate from DMR", () => {
  const onApply = vi.fn<() => Promise<boolean>>(async () => true);
  const onControls = vi.fn<() => void>();
  const onSpeechPreferences = vi.fn<() => void>();
  localStorage.setItem(
    "spectrum.nxdn.radios.v1",
    JSON.stringify({"101": "Unit A"})
  );
  localStorage.setItem(
    "spectrum.nxdn.voice.v1",
    JSON.stringify({names: {"42": "Dispatch"}})
  );
  localStorage.setItem(
    "spectrum.dmr.voice.v1",
    JSON.stringify({defaultListen: false})
  );
  const ui = render(
    <ReplayFilesProvider>
      <NxdnPanel
        settings={{
          ...defaults,
          decoder: "nxdn",
          channel: 100106250,
          bandwidth: 6250
        }}
        batch={null}
        active={false}
        busy={false}
        playing={false}
        replay={null}
        onApply={onApply}
        onControls={onControls}
        onSpeechPreferences={onSpeechPreferences}
        onReplay={async () => {}}
        onStop={async () => {}}
      />
    </ReplayFilesProvider>
  );
  expect(onControls).toHaveBeenCalledWith(
    expect.objectContaining({defaultListen: true})
  );
  expect(ui.getByLabelText("Active NXDN channels").textContent).toContain(
    "100.10625 MHz"
  );
  expect(onSpeechPreferences).toHaveBeenCalledWith(
    expect.objectContaining({
      names: {42: "Dispatch"},
      radios: {101: "Unit A"},
      defaultListen: true
    })
  );
  localStorage.clear();
});
