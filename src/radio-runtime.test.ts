import {expect, it} from "vitest";
import {usbError} from "./radio-runtime";

it("distinguishes a cancelled chooser from a busy device and an unplugged receiver", () => {
  expect(usbError(new Error("No device selected"))).toContain("canceled");
  expect(usbError("Could not claim interface")).toContain(
    "Close other SDR apps"
  );
  expect(usbError("transfer failed")).toContain("reconnect");
  expect(usbError("Unexpected sample rate")).toBe("Unexpected sample rate");
});
