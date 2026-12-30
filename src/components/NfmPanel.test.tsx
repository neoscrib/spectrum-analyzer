// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {NfmPanel} from "./NfmPanel";

it("marks synthetic narrowband FM data even without open squelch", () => {
  const ui = render(<NfmPanel active test status={null} />);
  expect(ui.getByText(/GENERATED NFM IQ/)).toBeTruthy();
  ui.rerender(<NfmPanel active test={false} status={null} />);
  expect(ui.queryByText(/GENERATED NFM IQ/)).toBeNull();
});
