import {expect, it} from "vitest";
import {workers} from "./radio.fixture";
import {RadioSession} from "./radio";
import {defaults} from "./model";
import {DEFAULT_REPLAY} from "./meteor/replay";

it("rejects an incompatible recording before starting a worker and leaves the session reusable", async () => {
  const session = new RadioSession();
  const file = new File([new Uint8Array(128)], "test.cu8");
  const iq = {
    format: "cu8" as const,
    sampleRate: 240000,
    offset: 0,
    length: file.size
  };
  await expect(
    session.replay(file, iq, defaults, DEFAULT_REPLAY)
  ).rejects.toThrow("CU8 at 2.4 MSPS");
  expect(workers).toHaveLength(0);
  await session.replay(
    file,
    iq,
    {...defaults, decoder: "none"},
    DEFAULT_REPLAY
  );
  expect(session.isRunning).toBe(true);
  await session.stop();
  expect(session.isRunning).toBe(false);
  expect(workers[0]?.terminate).toHaveBeenCalledOnce();
});
