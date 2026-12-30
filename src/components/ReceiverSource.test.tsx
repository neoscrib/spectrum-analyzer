// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {sourceDefaults, defaultSource} from "../sources/model";
import {ReceiverSource} from "./ReceiverSource";

it("selects the remote receiver before any hardware is opened", () => {
  const change = vi.fn<() => void>();
  const ui = render(
    <ReceiverSource
      rate={2400000}
      onRateChange={() => {}}
      known={false}
      options={defaultSource}
      info={sourceDefaults("rtl")}
      disabled={false}
      onChange={change}
    />
  );
  fireEvent.change(ui.getByLabelText("Radio source"), {
    target: {value: "spyserver"}
  });
  expect(change).toHaveBeenCalledWith(
    expect.objectContaining({kind: "spyserver"})
  );
});
