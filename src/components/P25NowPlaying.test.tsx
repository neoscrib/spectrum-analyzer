// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {DEFAULT_P25_MIX, type P25Mix} from "../p25/audio";
import {lockedControl} from "../test/trunk";
import {P25NowPlaying} from "./P25NowPlaying";

const control = 851125000;
const config = newSite(control);
it("drops the control channel row once the last locked status becomes stale", () => {
  const view = (fresh: boolean) => (
    <P25NowPlaying
      status={lockedControl()}
      config={config}
      control={control}
      active
      playing
      fresh={fresh}
      mix={DEFAULT_P25_MIX}
      onMix={vi.fn<(mix: P25Mix) => void>()}
      onVoiceLimit={vi.fn<(limit: number) => void>()}
    />
  );
  const ui = render(view(true));
  expect(ui.getByTestId("p25-control-row").textContent).toContain("851.125000");
  ui.rerender(view(false));
  expect(ui.queryByTestId("p25-control-row")).toBeNull();
});
