// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {P25AudioTiming} from "./P25AudioTiming";

it("identifies playback gaps separately from vocoder concealment", () => {
  const ui = render(
    <P25AudioTiming
      feed={{
        status: null,
        events: [],
        timing: [
          {kind: "gap", talkgroup: 12, time: 1.25, milliseconds: 50},
          {kind: "concealment", talkgroup: 21, time: 1.5, milliseconds: 20}
        ]
      }}
    />
  );
  expect(ui.getByText("Decoded gap")).toBeTruthy();
  expect(ui.getByText("Phase I concealment")).toBeTruthy();
  expect(ui.getByText("1.25 s")).toBeTruthy();
});
