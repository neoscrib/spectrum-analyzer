// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {maritime} from "../test/tracking";
import {aisDefaults, type AisMessage} from "../ais/model";

import {AisMessages} from "./AisMessages";

it("opens the exact retained raw message selected by timestamp", () => {
  const setMessage =
    vi.fn<(m: React.SetStateAction<AisMessage | null>) => void>();
  const m: AisMessage = {
    type: 5,
    channel: "B",
    sample: 10,
    seconds: 8,
    bits: 8,
    hex: "00",
    fcsHex: "ffff",
    repeat: 0,
    description: "Report",
    fcsValid: true,
    frequencyOffsetHz: 1,
    signalDbfs: -30,
    mmsi: "123456789",
    supported: false,
    valid: true,
    warnings: [],
    data: {}
  };
  const ui = render(
    <AisMessages
      b={{...maritime, messages: [m]}}
      o={aisDefaults}
      message={null}
      setMessage={setMessage}
    />
  );
  fireEvent.click(ui.getByText("8.000 s"));
  expect(setMessage).toHaveBeenCalledWith(m);
  expect(ui.getByText("Raw · FCS valid")).toBeTruthy();
});
