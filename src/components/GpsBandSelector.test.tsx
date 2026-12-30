// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {l2Defaults} from "../gps/model";
import {GpsBandSelector} from "./GpsBandSelector";

it("restores the previously saved acquisition settings for the other GPS band", () => {
  const alternate = {...l2Defaults, prns: [12, 19]};
  const apply = vi
    .fn<(options: typeof alternate) => Promise<void>>()
    .mockResolvedValue(undefined);
  const ui = render(
    <GpsBandSelector
      batch={null}
      l2={false}
      settings={{...defaults, gpsAlternate: alternate}}
      readOnly={false}
      active={false}
      replay={null}
      onApply={apply}
      setError={vi.fn<() => void>()}
    />
  );
  fireEvent.change(ui.getByLabelText("GPS signal"), {target: {value: "l2c"}});
  expect(apply).toHaveBeenCalledWith(alternate);
});
