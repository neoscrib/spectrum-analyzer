import type {Suggestion} from "../dmr/discovery";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {suggestion, traffic} from "../dmr/discovery.fixture";
import {suggestionKey} from "./dmr-format";
import {DmrSurveyActions} from "./DmrSurveyActions";

it("blocks a selected repeater when its frequency conflicts with the existing plan", () => {
  const ui = render(
    <DmrSurveyActions
      suggestions={[suggestion]}
      selected={[suggestionKey(suggestion)]}
      color="3"
      inputs={[{number: 1, hz: traffic}]}
      disabled={false}
      running={false}
      onUse={vi.fn<(items: Suggestion[]) => void>()}
      setSelected={vi.fn<() => void>()}
      setMessage={vi.fn<() => void>()}
    />
  );
  expect(ui.getByText("Use selected mappings")).toHaveProperty(
    "disabled",
    true
  );
});
