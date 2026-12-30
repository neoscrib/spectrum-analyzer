import {expect, it, vi} from "vitest";
import {workerScope} from "../test/worker";
import {defaults} from "../model";
import {DecoderHost} from "./decoder-host";

it("ignores stale IQ revisions and returns current sample metrics without a hidden spectrum", async () => {
  const {send, deliver, close} = workerScope();
  const configure = vi
    .spyOn(DecoderHost.prototype, "configure")
    .mockResolvedValue(undefined);
  await import("./capture.worker");
  await deliver({
    type: "init",
    revision: 2,
    settings: {...defaults, decoder: "none"},
    spectrum: false
  });
  await deliver({type: "iq", revision: 1, data: new ArrayBuffer(64)});
  await deliver({type: "iq", revision: 2, data: new ArrayBuffer(128)});
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[0]).toMatchObject({
    type: "processed",
    samples: 64,
    spectrum: undefined,
    revision: 2
  });
  await deliver({type: "close"});
  expect(close).toHaveBeenCalledOnce();
  configure.mockRestore();
});
