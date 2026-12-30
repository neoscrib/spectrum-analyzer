// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {radio, rest} from "../dmr/discovery.fixture";
import type {AcquireSurvey, Suggestion} from "../dmr/discovery";
import {DmrDiscovery} from "./DmrDiscovery";

it("requires a live receiver to scan candidate downlinks", () => {
  const acquire = vi.fn<AcquireSurvey>();
  const ui = render(
    <DmrDiscovery
      receiver={radio}
      channel={rest}
      live={false}
      disabled={false}
      onAcquire={acquire}
      inputs={[]}
      color=""
      onUse={vi.fn<(items: Suggestion[]) => void>()}
    />
  );
  fireEvent.click(ui.getByText(/Discover channel plan/));
  expect(ui.getByText("Start scan")).toHaveProperty("disabled", true);
  expect(acquire).not.toHaveBeenCalled();
});
