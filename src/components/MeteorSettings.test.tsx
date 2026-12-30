// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";

import {MeteorSettings} from "./MeteorSettings";

it("clears stale orbital elements when switching satellites", () => {
  const patch = vi.fn<() => void>();
  const ui = render(
    <MeteorSettings
      setError={vi.fn<() => void>()}
      draft={{...defaults.meteor, tle: "old"}}
      patch={patch}
      setPrediction={vi.fn<() => void>()}
      busy={false}
      replaying={false}
      applyOptions={vi.fn<(frequency?: number) => Promise<void>>()}
      prediction={null}
    />
  );
  fireEvent.change(ui.getByLabelText(/Satellite profile/), {
    target: {value: "40069"}
  });
  expect(patch).toHaveBeenCalledWith(
    expect.objectContaining({
      satellite: 40069,
      tle: "",
      mode: "qpsk",
      nrzm: false
    })
  );
});
