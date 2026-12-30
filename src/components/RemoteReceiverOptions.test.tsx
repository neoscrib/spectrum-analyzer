// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaultSource} from "../sources/model";
import {RemoteReceiverOptions} from "./RemoteReceiverOptions";

it("passes through an explicit IQ format while retaining bridge settings", () => {
  const change = vi.fn<() => void>();
  const options = {...defaultSource, kind: "soapy" as const};
  const ui = render(
    <RemoteReceiverOptions
      options={options}
      disabled={false}
      finding={false}
      setFinding={() => {}}
      setError={() => {}}
      setDevices={() => {}}
      devices={[]}
      onChange={change}
    />
  );
  fireEvent.change(ui.getByLabelText("Bridge IQ sample format"), {
    target: {value: "cf32"}
  });
  expect(change).toHaveBeenCalledWith({...options, iqFormat: "cf32"});
});
