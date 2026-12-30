import {expect, it, vi} from "vitest";
import {rtlTransfer} from "./rtl";

it("uses exactly the returned view for short RTL transfers and never fabricates samples", async () => {
  const bytes = Uint8Array.of(255, 255, 1, 2, 3, 4, 255, 255);
  const transferIn = vi
    .fn<
      (
        endpoint: number,
        size: number
      ) => Promise<{status: USBTransferStatus; data?: DataView}>
    >()
    .mockResolvedValueOnce({
      status: "ok",
      data: new DataView(bytes.buffer, 2, 4)
    })
    .mockResolvedValueOnce({status: "ok", data: new DataView(bytes.buffer)})
    .mockResolvedValueOnce({status: "stall"})
    .mockResolvedValueOnce({
      status: "ok",
      data: new DataView(bytes.buffer, 0, 3)
    })
    .mockResolvedValueOnce({
      status: "ok",
      data: new DataView(bytes.buffer, 0, 0)
    });
  const clearHalt = vi.fn<USBDevice["clearHalt"]>(async () => {});
  const device = {transferIn, clearHalt} as unknown as USBDevice;
  expect(new Uint8Array((await rtlTransfer(device, 4)).data)).toEqual(
    Uint8Array.of(1, 2, 3, 4)
  );
  expect((await rtlTransfer(device, 4)).data).toBe(bytes.buffer);
  await expect(rtlTransfer(device, 4)).rejects.toThrow(/stall/);
  expect(clearHalt).toHaveBeenCalledWith("in", 1);
  await expect(rtlTransfer(device, 4)).rejects.toThrow(/3 of 8/);
  await expect(rtlTransfer(device, 4)).rejects.toThrow(/0 of 8/);
});
