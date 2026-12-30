import {
  device,
  reads,
  workers,
  completeReads,
  pair,
  stop
} from "./radio.fixture";
import {required} from "./required.ts";
import {expect, it, vi} from "vitest";
import {defaults} from "./model";
import {RadioSession} from "./radio";

it("drains the remaining USB read before retuning and discards old-frequency buffers", async () => {
  const session = new RadioSession();
  await session.connect(defaults);
  device.setCenterFrequency.mockClear();
  const updating = session.update({
    ...defaults,
    center: 101e6,
    channel: 101.1e6
  });
  const first = reads.shift()!;
  first.resolve({data: new ArrayBuffer(131072)});
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(device.setCenterFrequency).not.toHaveBeenCalled();
  expect(device.readSamples).toHaveBeenCalledTimes(2);
  reads.shift()!.resolve({data: new ArrayBuffer(131072)});
  await updating;
  expect(device.setCenterFrequency).toHaveBeenCalledWith(101e6);
  expect(
    required(workers[0]).messages.filter((m) => m.type === "iq")
  ).toHaveLength(0);
  await stop(session);
});

it("serializes tuning and gain writes between fully drained USB read pairs", async () => {
  const session = new RadioSession();
  await session.connect(defaults);
  device.setCenterFrequency.mockClear();
  device.setGain.mockClear();
  const updating = session.update({
    ...defaults,
    center: 101e6,
    channel: 101.1e6,
    gain: 30
  });
  expect(device.setCenterFrequency).not.toHaveBeenCalled();
  await pair();
  await updating;
  expect(device.setCenterFrequency).toHaveBeenCalledWith(101e6);
  expect(device.setGain).toHaveBeenCalledWith(30);
  expect(
    required(workers[0]).messages.some(
      (m) => m.type === "configure" && m.revision === 2
    )
  ).toBe(true);
  await stop(session);
});

it("moves a live DMR receiver and preserves the channel plan and recording lock", async () => {
  const {downloadSink} = await import("./recording/storage");
  const session = new RadioSession();
  const capacity = {
    enabled: true,
    color: 8,
    repeaters: [
      {number: 1, hz: 461150000},
      {number: 2, hz: 465250000}
    ]
  };
  await session.connect({
    ...defaults,
    decoder: "dmr",
    center: 461700000,
    channel: 461150000,
    bandwidth: 12500,
    dmr: {...defaults.dmr, capacity}
  });
  device.setGain.mockClear();
  const pending = session.recenterDmr(465150000, 465250000);
  await pair();
  await pending;
  expect(device.setGain).not.toHaveBeenCalled();
  expect(
    required(workers[0]).messages.find((m) => m.type === "recenter")
  ).toMatchObject({
    settings: {center: 465150000, channel: 465250000, dmr: {capacity}},
    revision: 2
  });
  session.startRecording(downloadSink("dmr.cu8"), 0);
  await expect(session.recenterDmr(461700000, 461150000)).rejects.toThrow(
    /during recording/
  );
  await stop(session);
});

it("auto-centers P25 Trunking after draining USB without replacing its decoder or control frequency", async () => {
  const {downloadSink} = await import("./recording/storage");
  const session = new RadioSession();
  await session.connect({
    ...defaults,
    decoder: "p25",
    bandwidth: 12500,
    center: 852400000,
    channel: 853075000
  });
  device.setCenterFrequency.mockClear();
  device.setGain.mockClear();
  let finishTune!: () => void;
  device.setCenterFrequency.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finishTune = resolve;
      })
  );
  const pending = session.recenterP25(853850000);
  await pair();
  expect(reads).toHaveLength(6);
  expect(device.setCenterFrequency).not.toHaveBeenCalled();
  await completeReads(6);
  expect(() => session.startRecording(downloadSink("blocked.cu8"), 2)).toThrow(
    /finish tuning/
  );
  finishTune();
  await pending;
  expect(reads).toHaveLength(8);
  expect(device.setCenterFrequency).toHaveBeenCalledWith(853850000);
  expect(device.setGain).not.toHaveBeenCalled();
  expect(
    required(workers[0]).messages.find((m) => m.type === "recenter")
  ).toMatchObject({
    settings: {center: 853850000, channel: 853075000},
    revision: 2
  });
  expect(
    required(workers[0]).messages.some((m) => m.type === "configure")
  ).toBe(false);
  await stop(session);
});

it("isolates search measurements by tuning revision and dwell ID and aborts without accepting old results", async () => {
  const session = new RadioSession();
  await session.connect(defaults);
  const worker = required(workers[0]);
  const controller = new AbortController();
  const settled = vi.fn<() => void>();
  const measuring = session.measureFrequency(
    {...defaults, decoder: "none", center: 434e6, channel: 434e6, gain: 22.9},
    2400000,
    0.5,
    controller.signal,
    settled,
    1.2
  );
  await pair();
  const command = worker.messages.find(
    (m) => m.type === "search-measure" && m.command
  );
  expect(command?.type).toBe("search-measure");
  if (command?.type !== "search-measure" || !command.command) {
    throw Error("Missing measurement");
  }
  const {id, revision} = command.command;
  expect(command.command.reactionSeconds).toBe(1.2);
  expect(device.setGain).toHaveBeenLastCalledWith(22.9);
  const frame = {
    type: "processed" as const,
    events: [],
    rms: -40,
    clipping: 0,
    elapsed: 1,
    samples: 65536,
    revision
  };
  worker.onmessage?.({
    data: {...frame, revision: revision - 1, search: {id, settled: true}}
  });
  worker.onmessage?.({
    data: {...frame, search: {id: id - 1, settled: true}}
  });
  expect(settled).not.toHaveBeenCalled();
  worker.onmessage?.({data: {...frame, search: {id, settled: true}}});
  expect(settled).toHaveBeenCalledOnce();
  controller.abort();
  await expect(measuring).rejects.toThrow(/canceled/);
  expect(worker.messages.at(-1)).toEqual({
    type: "search-measure",
    command: null
  });
  // The next operation can restore the entire original receiver configuration.
  const restoring = session.update(defaults);
  await pair();
  await restoring;
  expect(device.setCenterFrequency).toHaveBeenLastCalledWith(defaults.center);
  expect(device.setGain).toHaveBeenLastCalledWith(defaults.gain);
  await stop(session);
});

it("waits for an in-flight retune on search cancel, then restores original auto gain without enabling a dwell", async () => {
  const session = new RadioSession();
  const original = {...defaults, gain: null};
  await session.connect(original);
  const controller = new AbortController();
  const measuring = session.measureFrequency(
    {...original, decoder: "none", gain: 22.9, center: 434e6, channel: 434e6},
    2400000,
    0.5,
    controller.signal
  );
  controller.abort();
  // A canceled user action must not leave a delayed hardware write after restore.
  await Promise.all([expect(measuring).rejects.toThrow(/aborted/i), pair()]);
  expect(
    required(workers[0]).messages.some(
      (m) => m.type === "search-measure" && m.command
    )
  ).toBe(false);
  const restoring = session.update(original);
  await pair();
  await restoring;
  expect(device.setCenterFrequency).toHaveBeenLastCalledWith(original.center);
  expect(device.setGain).toHaveBeenLastCalledWith(null);
  await stop(session);
});
