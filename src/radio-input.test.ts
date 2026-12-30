import {mocks, device, reads, workers, pair, stop} from "./radio.fixture";
import {required} from "./required.ts";
import {expect, it, vi} from "vitest";
import {defaults, SAMPLE_RATE} from "./model";
import {RadioSession} from "./radio";

it("resumes a late synthetic block immediately without skipping a whole audio interval or queueing IQ", async () => {
  vi.useFakeTimers();
  const session = new RadioSession();
  try {
    await session.test(defaults);
    const worker = required(workers[0]);
    const generated = () =>
      worker.messages.filter((message) => message.type === "test").length;
    expect(generated()).toBe(1);
    // The 27.3 ms deadline expires while the first block is still in flight.
    await vi.advanceTimersByTimeAsync(35);
    expect(generated()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    worker.onmessage?.({
      data: {
        type: "processed",
        events: [],
        rms: -20,
        clipping: 0,
        elapsed: 35,
        samples: 65536,
        revision: 1
      }
    });
    expect(generated()).toBe(2);
    expect(workers).toHaveLength(1);
    // It still allows only one in-flight block, even under sustained delay.
    await vi.advanceTimersByTimeAsync(100);
    expect(generated()).toBe(2);
    await session.stop();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    await session.stop();
    vi.useRealTimers();
  }
});

it("opens the USB chooser in the click gesture, then initializes fixed-rate acquisition", async () => {
  const session = new RadioSession();
  const opening = session.connect(defaults);
  expect(mocks.get).toHaveBeenCalledOnce();
  expect(workers).toHaveLength(0);
  await opening;
  expect(device.setSampleRate).toHaveBeenCalledWith(SAMPLE_RATE);
  expect(device.enableBiasTee).toHaveBeenCalledWith(false);
  expect(device.readSamples).toHaveBeenCalledTimes(2);
  await stop(session);
});

it("replaces each completed USB read immediately and preserves request order", async () => {
  const session = new RadioSession();
  await session.connect(defaults);
  const buffer = (id: number) => {
    const data = new ArrayBuffer(131072);
    new Uint8Array(data)[0] = id;
    return {data};
  };
  const first = reads.shift()!;
  first.resolve(buffer(1));
  await vi.waitFor(() => expect(device.readSamples).toHaveBeenCalledTimes(3));
  // The second transfer is still outstanding; waiting for pairs would stall here.
  expect(reads).toHaveLength(2);
  const second = required(reads.shift());
  const third = required(reads.shift());
  expect(reads).toHaveLength(0);
  third.resolve(buffer(3));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const worker = required(workers[0]);
  const ids = () =>
    worker.messages
      .filter((m) => m.type === "iq")
      .map((m) => new Uint8Array(m.data)[0]);
  expect(ids()).toEqual([1]);
  const processed = {
    type: "processed" as const,
    events: [],
    rms: -10,
    clipping: 0,
    elapsed: 1,
    samples: 65536,
    revision: 1
  };
  worker.onmessage?.({data: processed});
  second.resolve(buffer(2));
  await vi.waitFor(() => expect(device.readSamples).toHaveBeenCalledTimes(5));
  expect(ids()).toEqual([1, 2]);
  worker.onmessage?.({data: processed});
  expect(ids()).toEqual([1, 2, 3]);
  await stop(session);
});

it("drains both reads on unplug and reports an actionable error", async () => {
  const session = new RadioSession();
  session.onError = vi.fn<RadioSession["onError"]>();
  await session.connect(defaults);
  const first = required(reads.shift());
  const second = required(reads.shift());
  expect(reads).toHaveLength(0);
  first.reject(Error("USB transfer failed"));
  await Promise.resolve();
  expect(device.close).not.toHaveBeenCalled();
  second.reject(Error("USB disconnected"));
  await vi.waitFor(() => expect(session.onError).toHaveBeenCalledOnce());
  await session.stop();
  expect(device.close).toHaveBeenCalledOnce();
});

it("keeps eight RTL GPS transfers posted even when DSP is busy and drains them before reconfiguration", async () => {
  const session = new RadioSession();
  const gps = {
    ...defaults,
    decoder: "gps" as const,
    channel: 1575420000,
    center: 1575420000,
    bandwidth: 2046000
  };
  await session.connect(gps);
  expect(reads).toHaveLength(8);
  await pair();
  await pair();
  expect(reads).toHaveLength(8);
  expect(
    required(workers[0]).messages.filter((m) => m.type === "iq")
  ).toHaveLength(1);
  const request = session.update({...gps, gain: 30});
  await pair();
  expect(reads).toHaveLength(6);
  for (const r of reads.splice(0)) {
    r.resolve({data: new ArrayBuffer(131072)});
  }
  await request;
  expect(reads).toHaveLength(8);
  await stop(session);
});
