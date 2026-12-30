// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {DEFAULT_P25_MIX} from "../p25/audio";
import {CallAudioControls} from "./CallAudioControls";

it("mutes only the requested talkgroup and preserves the original mix", () => {
  const onMix = vi.fn<() => void>();
  const ui = render(
    <CallAudioControls
      label="Dispatch"
      id={55}
      mix={DEFAULT_P25_MIX}
      onMix={onMix}
    />
  );
  fireEvent.click(ui.getByLabelText("Mute audio for Dispatch"));
  expect(onMix).toHaveBeenCalledWith({...DEFAULT_P25_MIX, muted: [55]});
  expect(DEFAULT_P25_MIX.muted).toEqual([]);
});
