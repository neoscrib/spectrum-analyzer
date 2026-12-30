// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {l2Defaults} from "../gps/model";
import {GpsAcquisitionForm} from "./GpsAcquisitionForm";

it("exposes only the fine Doppler steps supported by L2C acquisition", () => {
  const ui = render(
    <GpsAcquisitionForm
      prns="all"
      setPrns={vi.fn<() => void>()}
      readOnly={false}
      draft={l2Defaults}
      setDraft={vi.fn<() => void>()}
      l2
    />
  );
  const options = ui
    .getByLabelText("GPS Doppler step")
    .querySelectorAll("option");
  expect(Array.from(options, (o) => o.value)).toEqual(["12.5", "25"]);
});
