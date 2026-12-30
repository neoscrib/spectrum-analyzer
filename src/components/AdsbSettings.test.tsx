// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";

import {AdsbSettings} from "./AdsbSettings";

it("rejects half a coordinate pair and stores the completed location", () => {
  const onSettings = vi.fn<(s: typeof defaults) => void>();
  const setError = vi.fn<(s: React.SetStateAction<string>) => void>();
  const ui = render(
    <AdsbSettings
      settings={defaults}
      busy={false}
      active={false}
      replay={null}
      onSettings={onSettings}
      setError={setError}
    />
  );
  const submit = ui.getByText("Save receiver location");
  fireEvent.change(ui.getByLabelText("ADS-B receiver latitude"), {
    target: {value: "45"}
  });
  fireEvent.click(submit);
  expect(setError).toHaveBeenCalledWith("Enter both coordinates.");
  expect(onSettings).not.toHaveBeenCalled();
  fireEvent.change(ui.getByLabelText("ADS-B receiver longitude"), {
    target: {value: "-93"}
  });
  fireEvent.click(submit);
  expect(onSettings).toHaveBeenCalledWith({
    ...defaults,
    adsb: {...defaults.adsb, receiver: {lat: 45, lon: -93}}
  });
});
