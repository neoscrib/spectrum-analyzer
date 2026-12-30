// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {ReplayFilesProvider} from "./recording/ReplayFilesProvider";
import "fake-indexeddb/auto";
import {App} from "./App";

it("keeps the previous radio frequency when changing modulation to AM", () => {
  const ui = render(
    <ReplayFilesProvider>
      <App />
    </ReplayFilesProvider>
  );
  const center = ui.getByLabelText("CENTER FREQUENCY");
  if (!(center instanceof HTMLInputElement)) {
    throw Error("Expected a tuning input");
  }
  const initial = center.value;
  fireEvent.change(ui.getByLabelText("Decoder"), {target: {value: "am"}});
  expect(ui.getByText(/Selecting AM/)).toBeTruthy();
  expect(center.value).toBe(initial);
  ui.unmount();
});
