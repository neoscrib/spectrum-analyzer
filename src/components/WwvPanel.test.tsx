// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {WwvPanel} from "./WwvPanel";

it("labels generated time and renders one symbol per second", () => {
  const ui = render(<WwvPanel status={null} active test testSpeed={16} />);
  expect(ui.getByText(/Generated test transmission/)).toBeTruthy();
  expect(ui.getByLabelText("Received 60-second frame").children).toHaveLength(
    60
  );
});
