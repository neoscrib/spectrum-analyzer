// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {DmrTrunkStatus} from "./DmrTrunkStatus";

it("identifies an unmapped rest repeater and warns about fixed capture limits", () => {
  const ui = render(
    <DmrTrunkStatus
      plan={undefined}
      restRepeater={4}
      rest={7}
      c={undefined}
      active
      following
      labels={[]}
      batch={null}
      fixed
      missing={undefined}
    />
  );
  expect(ui.getByText(/Fixed capture/)).toBeTruthy();
  expect(ui.container.textContent).toMatch(/R4|repeater 4/i);
});
