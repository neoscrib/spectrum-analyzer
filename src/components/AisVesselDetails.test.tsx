// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, renderHook} from "@testing-library/react";
import {ship, maritime} from "../test/tracking";
import {aisDefaults} from "../ais/model";
import {useAisVessels} from "./useAisVessels";
import {AisVesselDetails} from "./AisVesselDetails";

it("uses the MMSI when the vessel name is no longer fresh", () => {
  const {result} = renderHook(() =>
    useAisVessels({o: aisDefaults, now: 30000, b: maritime})
  );
  const ui = render(
    <AisVesselDetails
      view={result.current}
      vessel={ship}
      setMessage={() => {}}
    />
  );
  expect(ui.getByText("Selected · 123456789")).toBeTruthy();
});
