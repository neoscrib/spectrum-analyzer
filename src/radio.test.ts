import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {defaults, SAMPLE_RATE} from "./model";
import type {WorkerIn, WorkerOut} from "./types";

const mocks = vi.hoisted(() => ({
  get: vi.fn<() => Promise<ReturnType<typeof makeDevice>>>()
}));
vi.mock("@jtarrio/webrtlsdr/rtlsdr.js", () => ({
  RTL2832U_Provider: class {
    get = mocks.get;
  }
}));
import {RadioSession} from "./radio";
import {starterLibrary, captureWindows} from "./presets/model";

let device: ReturnType<typeof makeDevice>;
let reads: {
  resolve: (block: {data: ArrayBuffer}) => void;
  reject: (error: Error) => void;
}[];
let workers: FakeWorker[];
function makeDevice() {
  return {
    setSampleRate: vi.fn<(rate: number) => Promise<number>>(
      async (rate: number) => rate
    ),
    setFrequencyCorrection: vi.fn<(ppm: number) => Promise<void>>(
      async () => {}
    ),
    setCenterFrequency: vi.fn<(frequency: number) => Promise<void>>(
      async () => {}
    ),
    setGain: vi.fn<(gain: number | null) => Promise<void>>(async () => {}),
    enableBiasTee: vi.fn<(enabled: boolean) => Promise<void>>(async () => {}),
    resetBuffer: vi.fn<() => Promise<void>>(async () => {}),
    close: vi.fn<() => Promise<void>>(async () => {}),
    readSamples: vi.fn<(count: number) => Promise<{data: ArrayBuffer}>>(
      () =>
        new Promise<{data: ArrayBuffer}>((resolve, reject) =>
          reads.push({resolve, reject})
        )
    )
  };
}
class FakeWorker {
  onmessage?: (event: {data: WorkerOut}) => void;
  onerror?: (event: {message: string}) => void;
  messages: WorkerIn[] = [];
  terminate = vi.fn<() => void>();
  constructor() {
    workers.push(this);
  }
  postMessage(message: WorkerIn) {
    this.messages.push(message);
    if (message.type === "init") {
      queueMicrotask(() => this.onmessage?.({data: {type: "ready"}}));
    }
  }
}
beforeEach(() => {
  reads = [];
  workers = [];
  device = makeDevice();
  mocks.get.mockReset().mockResolvedValue(device);
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", {usb: {}});
});
afterEach(() => vi.unstubAllGlobals());
async function completeReads(count: number) {
  const pending = reads.splice(0, count);
  expect(pending).toHaveLength(count);
  for (const read of pending) {
    read.resolve({data: new ArrayBuffer(131072)});
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
}
const pair = () => completeReads(2);
async function stop(session: RadioSession) {
  const stopping = session.stop();
  for (const read of reads.splice(0)) {
    read.resolve({data: new ArrayBuffer(131072)});
  }
  await stopping;
}

it("keeps ordinary reception available without the optional speech crypto APIs", async () => {
  vi.stubGlobal("crypto", {});
  const session = new RadioSession();
  await session.test(defaults);
  expect(workers[0].messages.some((m) => m.type === "init")).toBe(true);
  await session.stop();
});

it("resumes a late synthetic block immediately without skipping a whole audio interval or queueing IQ", async () => {
  vi.useFakeTimers();
  const session = new RadioSession();
  try {
    await session.test(defaults);
    const worker = workers[0];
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

it("changes plot visibility and stereo without retuning, resetting the decoder, or changing the source revision", async () => {
  const session = new RadioSession();
  session.setWfmMultiplex(true);
  session.setSpectrumEnabled(false);
  const plots = {spectrumFps: 15, multiplex: {fps: 20, decayMs: 1000}};
  session.setPlotSettings(plots);
  await session.connect(defaults);
  const worker = workers[0];
  expect(worker.messages[0]).toMatchObject({
    type: "init",
    multiplex: true,
    spectrum: false,
    plots
  });
  device.setCenterFrequency.mockClear();
  device.setGain.mockClear();
  session.setPlotSettings({...plots, spectrumFps: 30});
  session.setSpectrumEnabled(true);
  session.setSpectrumEnabled(false);
  session.setWfmMultiplex(false);
  session.setWfmStereo(false);
  session.setWfmRds(false);
  session.setWfmMultiplex(true);
  expect(worker.messages.slice(1)).toEqual([
    {type: "plot-settings", plots: {...plots, spectrumFps: 30}},
    {type: "spectrum-visibility", enabled: true},
    {type: "spectrum-visibility", enabled: false},
    {type: "wfm-multiplex", enabled: false},
    {type: "wfm-stereo", enabled: false},
    {type: "wfm-rds", enabled: false},
    {type: "wfm-multiplex", enabled: true}
  ]);
  expect(device.setCenterFrequency).not.toHaveBeenCalled();
  expect(device.setGain).not.toHaveBeenCalled();
  const onFrame = vi.fn<RadioSession["onFrame"]>();
  session.onFrame = onFrame;
  worker.onmessage?.({
    data: {
      type: "processed",
      events: [],
      rms: -20,
      clipping: 0,
      elapsed: 5,
      samples: 65536,
      revision: 1
    }
  });
  expect(onFrame).toHaveBeenCalledOnce();
  await stop(session);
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
  const [second, third] = reads.splice(0);
  third.resolve(buffer(3));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const worker = workers[0];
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
  expect(workers[0].messages.filter((m) => m.type === "iq")).toHaveLength(0);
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
    workers[0].messages.some((m) => m.type === "configure" && m.revision === 2)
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
  expect(workers[0].messages.find((m) => m.type === "recenter")).toMatchObject({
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
  expect(workers[0].messages.find((m) => m.type === "recenter")).toMatchObject({
    settings: {center: 853850000, channel: 853075000},
    revision: 2
  });
  expect(workers[0].messages.some((m) => m.type === "configure")).toBe(false);
  await stop(session);
});
it("updates the RF center and all NFM virtual receivers in one worker configuration", async () => {
  const windows = captureWindows(starterLibrary().banks[0]);
  const config = (index: number) => ({
    bankId: "frs-gmrs",
    windowKey: windows.at(index)!.key,
    presets: windows.at(index)!.presets,
    holdId: null
  });
  const settings = {
    ...defaults,
    decoder: "nfm" as const,
    center: windows[0].center,
    channel: windows[0].presets[0].frequency,
    bandwidth: 12500
  };
  const session = new RadioSession();
  await session.connect(settings, config(0));
  expect(workers[0].messages[0]).toMatchObject({
    type: "init",
    monitor: config(0)
  });
  const updating = session.update(
    {
      ...settings,
      center: windows[1].center,
      channel: windows[1].presets[0].frequency
    },
    config(1)
  );
  await pair();
  await updating;
  expect(workers[0].messages.find((m) => m.type === "configure")).toMatchObject(
    {settings: {center: windows[1].center}, monitor: config(1)}
  );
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
  const worker = workers[0];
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

it("waits for reads before closing USB, then supports reconnecting", async () => {
  const session = new RadioSession();
  await session.connect(defaults);
  const stopping = session.stop();
  expect(device.close).not.toHaveBeenCalled();
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  await pair();
  await stopping;
  expect(device.close).toHaveBeenCalledOnce();
  await session.connect(defaults);
  expect(workers).toHaveLength(2);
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

it("drains both reads on unplug and reports an actionable error", async () => {
  const session = new RadioSession();
  session.onError = vi.fn<RadioSession["onError"]>();
  await session.connect(defaults);
  const [first, second] = reads.splice(0);
  first.reject(Error("USB transfer failed"));
  await Promise.resolve();
  expect(device.close).not.toHaveBeenCalled();
  second.reject(Error("USB disconnected"));
  await vi.waitFor(() => expect(session.onError).toHaveBeenCalledOnce());
  await session.stop();
  expect(device.close).toHaveBeenCalledOnce();
});

it("releases the receiver when initialization fails and rejects invalid settings before USB", async () => {
  const session = new RadioSession();
  await expect(session.connect({...defaults, span: 5e6})).rejects.toThrow(
    /Displayed bandwidth/
  );
  expect(mocks.get).not.toHaveBeenCalled();
  device.setSampleRate.mockRejectedValueOnce(Error("Sample rate failed"));
  await expect(session.connect(defaults)).rejects.toThrow(/Sample rate failed/);
  expect(device.close).toHaveBeenCalledOnce();
  expect(workers[0].terminate).toHaveBeenCalledOnce();
});

it("records returned IQ even across policy revisions, excludes stale capture IDs, and finalizes before tuning", async () => {
  const {downloadSink} = await import("./recording/storage");
  const session = new RadioSession();
  const states: import("./recording/model").RecordingState[] = [];
  session.onRecording = (state) => states.push(state);
  await session.connect({...defaults, decoder: "p25", bandwidth: 12500});
  session.startRecording(downloadSink("test.cu8"), 0);
  await expect(session.recenterP25(defaults.center)).rejects.toThrow(
    /during recording/
  );
  const worker = workers[0];
  const command = worker.messages.find((m) => m.type === "recording" && m.id)!;
  if (command.type !== "recording") {
    throw Error("Missing capture command");
  }
  session.setP25Policy({defaultListen: false, rules: []});
  const frame = {
    type: "processed" as const,
    events: [],
    rms: -10,
    clipping: 0,
    elapsed: 1,
    samples: 2,
    revision: 0
  };
  worker.onmessage?.({
    data: {
      ...frame,
      recording: {id: command.id, data: new Uint8Array([1, 2, 3, 4]).buffer}
    }
  });
  await session.stopRecording();
  const result = states.at(-1)!;
  expect(result.bytes).toBe(4);
  expect(new Uint8Array(await result.blob!.arrayBuffer())).toEqual(
    new Uint8Array([1, 2, 3, 4])
  );
  session.startRecording(downloadSink("second.cu8"), 0);
  worker.onmessage?.({
    data: {
      ...frame,
      recording: {id: command.id, data: new Uint8Array([9, 9]).buffer}
    }
  });
  const next = worker.messages
    .filter((m) => m.type === "recording" && m.id)
    .at(-1)!;
  if (next.type !== "recording") {
    throw Error("Missing capture command");
  }
  worker.onmessage?.({
    data: {
      ...frame,
      recording: {id: next.id, data: new Uint8Array([5, 6]).buffer}
    }
  });
  const updating = session.update({
    ...defaults,
    center: 101e6,
    channel: 101.1e6
  });
  await vi.waitFor(() => expect(states.at(-1)?.phase).toBe("complete"));
  expect(states.at(-1)?.bytes).toBe(2);
  expect(states.at(-1)?.info?.settings.center).toBe(defaults.center);
  expect(states.at(-1)?.reason).toContain("configuration changed");
  await completeReads(8);
  await updating;
  expect(reads).toHaveLength(2);
  session.startRecording(downloadSink("third.cu8"), 0);
  await stop(session);
  expect(states.at(-1)?.phase).toBe("complete");
  expect(states.at(-1)?.reason).toBe("Receiver stopped");
});

it("isolates search measurements by tuning revision and dwell ID and aborts without accepting old results", async () => {
  const session = new RadioSession();
  await session.connect(defaults);
  const worker = workers[0];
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
    workers[0].messages.some((m) => m.type === "search-measure" && m.command)
  ).toBe(false);
  const restoring = session.update(original);
  await pair();
  await restoring;
  expect(device.setCenterFrequency).toHaveBeenLastCalledWith(original.center);
  expect(device.setGain).toHaveBeenLastCalledWith(null);
  await stop(session);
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
  expect(workers[0].messages.filter((m) => m.type === "iq")).toHaveLength(1);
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
