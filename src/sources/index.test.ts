import {expect, it, vi} from "vitest";
import {openSource} from "./index";
import * as spyServer from "./spyserver";
import {defaultSource} from "./model";

it("forwards bandwidth requirements only to the selected remote receiver", async () => {
  const opts = {...defaultSource, kind: "spyserver" as const};
  const limits = {minSampleRate: 2400000, bandwidthHz: 200000};
  const open = vi
    .spyOn(spyServer, "openSpyServer")
    .mockRejectedValueOnce(Error("offline"));
  await expect(openSource(opts, 2400000, limits)).rejects.toThrow("offline");
  expect(open).toHaveBeenCalledWith(opts, 2400000, limits);
  open.mockRestore();
});
