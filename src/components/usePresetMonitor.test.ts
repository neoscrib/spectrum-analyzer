// @vitest-environment jsdom
import {expect, it} from "vitest";
import {loadHistory} from "./usePresetMonitor";

const entry = {
  id: "test",
  presetId: "1",
  name: "Weather",
  frequency: 162425000,
  started: 10,
  duration: 1,
  level: -18,
  code: "",
  test: false,
  end: "active"
};
it("restores real activity as stopped and skips generated or malformed entries", () => {
  localStorage.setItem(
    "spectrum-activity-v1",
    JSON.stringify([entry, {...entry, test: true}, {...entry, started: null}])
  );
  expect(loadHistory()).toEqual([{...entry, end: "stopped"}]);
  localStorage.removeItem("spectrum-activity-v1");
});
