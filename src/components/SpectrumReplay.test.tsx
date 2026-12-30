// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

import {SpectrumReplay} from "./SpectrumReplay";

it("keeps replay file selection disabled during live reception", () => {
  const ui = render(
    <ReplayFilesProvider>
      <SpectrumReplay
        settings={defaults}
        replay={null}
        active
        busy={false}
        onReplay={async () => {}}
        onStop={async () => {}}
      />
    </ReplayFilesProvider>
  );
  expect(
    ui.getByLabelText("Spectrum IQ recording").hasAttribute("disabled")
  ).toBe(true);
});
