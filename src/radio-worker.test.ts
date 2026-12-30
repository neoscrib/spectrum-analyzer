import {device, reads, workers, pair, stop} from "./radio.fixture";
import {required} from "./required.ts";
import {expect, it, vi} from "vitest";
import {defaults} from "./model";
import {RadioSession} from "./radio";
import {starterLibrary, captureWindows} from "./presets/model";

it("updates the RF center and all NFM virtual receivers in one worker configuration", async () => {
  const windows = captureWindows(required(starterLibrary().banks[0]));
  const config = (index: number) => ({
    bankId: "frs-gmrs",
    windowKey: windows.at(index)!.key,
    presets: windows.at(index)!.presets,
    holdId: null
  });
  const settings = {
    ...defaults,
    decoder: "nfm" as const,
    center: required(windows[0]).center,
    channel: required(required(windows[0]).presets[0]).frequency,
    bandwidth: 12500
  };
  const session = new RadioSession();
  await session.connect(settings, config(0));
  expect(required(workers[0]).messages[0]).toMatchObject({
    type: "init",
    monitor: config(0)
  });
  const updating = session.update(
    {
      ...settings,
      center: required(windows[1]).center,
      channel: required(required(windows[1]).presets[0]).frequency
    },
    config(1)
  );
  await pair();
  await updating;
  expect(
    required(workers[0]).messages.find((m) => m.type === "configure")
  ).toMatchObject({
    settings: {center: required(windows[1]).center},
    monitor: config(1)
  });
  await stop(session);
});

it("updates P25 Trunking policy without resetting control state and discards old-policy audio", async () => {
  const session = new RadioSession();
  session.onFrame = vi.fn<RadioSession["onFrame"]>();
  await session.connect({
    ...defaults,
    decoder: "p25",
    center: 852400000,
    channel: 853075000,
    bandwidth: 12500
  });
  expect(reads).toHaveLength(8);
  await pair();
  expect(reads).toHaveLength(8);
  const worker = required(workers[0]);
  const first = worker.messages.find((m) => m.type === "iq")!;
  if (first.type !== "iq") {
    throw Error("Missing IQ block");
  }
  session.setP25Policy({defaultListen: false, rules: []});
  const policy = worker.messages.find((m) => m.type === "p25-policy")!;
  if (policy.type !== "p25-policy") {
    throw Error("Missing policy update");
  }
  expect(policy.revision).toBeGreaterThan(first.revision);
  expect(worker.messages.filter((m) => m.type === "configure")).toHaveLength(0);
  const frame = {
    type: "processed" as const,
    events: [],
    rms: -10,
    clipping: 0,
    elapsed: 1,
    samples: 65536
  };
  worker.onmessage?.({data: {...frame, revision: first.revision}});
  expect(session.onFrame).not.toHaveBeenCalled();
  const newest = worker.messages.at(-1)!;
  expect(newest).toMatchObject({type: "iq", revision: policy.revision});
  worker.onmessage?.({data: {...frame, revision: policy.revision}});
  expect(session.onFrame).toHaveBeenCalledOnce();
  await stop(session);
});

it("stops on worker overload instead of silently dropping IQ continuity", async () => {
  const session = new RadioSession();
  session.onError = vi.fn<RadioSession["onError"]>();
  await session.connect(defaults);
  for (let i = 0; i < 7; i++) {
    await pair();
  }
  expect(session.onError).toHaveBeenCalledWith(
    expect.stringContaining("hidden sample gaps")
  );
  await stop(session);
  expect(device.close).toHaveBeenCalledOnce();
});
