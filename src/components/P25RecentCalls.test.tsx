// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {grant, rule} from "../p25/p25.fixture";
import {updateCallHistory} from "../p25/recent-calls";
import {P25RecentCalls} from "./P25RecentCalls";

it("displays UTC and the resolved talkgroup for a merged grant and voice transmission", () => {
  const calls = updateCallHistory(
    [],
    [grant, {...grant, kind: "voice", time: 2}],
    Date.parse("2026-06-01T21:54:29Z")
  );
  const ui = render(
    <P25RecentCalls
      recentCalls={calls}
      active
      generation={1}
      config={newSite(851125000)}
      resolve={(id) => rule(id)}
    />
  );
  expect(ui.getByText("21:54:30Z").getAttribute("datetime")).toBe(
    "2026-06-01T21:54:30.000Z"
  );
  expect(ui.getByText(rule(24194).name)).toBeTruthy();
  expect(ui.getByText("Unencrypted")).toBeTruthy();
});
