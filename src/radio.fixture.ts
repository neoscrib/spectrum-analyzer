import {afterEach, beforeEach, expect, vi} from "vitest";
import type {WorkerIn, WorkerOut} from "./types";
import type {RadioSession} from "./radio";

const mocks = vi.hoisted(() => ({
  get: vi.fn<() => Promise<ReturnType<typeof makeDevice>>>()
}));

vi.mock("@jtarrio/webrtlsdr/rtlsdr.js", () => ({
  RTL2832U_Provider: class {
    get = mocks.get;
  }
}));

export {mocks};

export let device: ReturnType<typeof makeDevice>;

export let reads: {
  resolve: (block: {data: ArrayBuffer}) => void;
  reject: (error: Error) => void;
}[];

export let workers: FakeWorker[];

const makeDevice = () => {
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
};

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

export const completeReads = async (count: number): Promise<void> => {
  const pending = reads.splice(0, count);
  expect(pending).toHaveLength(count);
  for (const read of pending) {
    read.resolve({data: new ArrayBuffer(131072)});
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
};

export const pair = (): Promise<void> => completeReads(2);

export const stop = async (session: RadioSession): Promise<void> => {
  const stopping = session.stop();
  for (const read of reads.splice(0)) {
    read.resolve({data: new ArrayBuffer(131072)});
  }
  await stopping;
};
