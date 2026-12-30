// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {suggestion, rest} from "../dmr/discovery.fixture";
import {DmrSurveyResults} from "./DmrSurveyResults";

it("shows matched-call evidence but makes a conflicting assignment unselectable", () => {
  const scan = {
    windows: [{center: rest, frequencies: [rest]}],
    duration: 30,
    progress: {seconds: 30, index: 0, carriers: []}
  };
  const ui = render(
    <DmrSurveyResults
      scan={scan}
      carriers={[]}
      suggestions={[{...suggestion, confidence: "Conflict"}]}
      running={false}
      selected={[]}
      setSelected={vi.fn<() => void>()}
    />
  );
  expect(ui.getByRole("checkbox")).toHaveProperty("disabled", true);
  expect(ui.getByText(/2 matched calls/)).toBeTruthy();
});
