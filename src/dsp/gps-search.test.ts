import {required} from "../required.ts";
import {afterEach, expect, it, vi} from "vitest";
import type {GpsReceiver} from "../wasm/gps";
import {LiveSearch} from "./gps-search";

const makeSearch = () => {
  const postMessage =
    vi.fn<
      (message: {dwell: {iq: Float32Array}}, transfers?: Transferable[]) => void
    >();
  const terminate = vi.fn<() => void>();
  const worker = {
    postMessage,
    terminate,
    onmessage: (_event: {data: unknown}) => {}
  };
  vi.stubGlobal(
    "Worker",
    class {
      constructor() {
        return worker;
      }
    }
  );
  const live = new LiveSearch({
    type: "init",
    compiled: {} as WebAssembly.Module,
    config: "{}",
    engine: "simd",
    sampleRate: 2400000
  });
  const native = {
    search_window: vi.fn<GpsReceiver["search_window"]>(
      () => new Float32Array(10)
    ),
    search_prn: () => 7,
    verify_hz: () => undefined,
    search_progress: vi.fn<GpsReceiver["search_progress"]>(() => true)
  };
  let end = 0;
  const tick = () =>
    live.tick(native as unknown as GpsReceiver, (end += 65536), 27, 4);
  return {
    live,
    tick,
    native,
    postMessage,
    terminate,
    reply: (data: unknown) => worker.onmessage({data})
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("allows just one outstanding search slice and transfers each dwell once", () => {
  const {live, tick, native, postMessage, terminate, reply} = makeSearch();
  tick();
  expect(native.search_window).not.toHaveBeenCalled();
  reply({type: "ready"});
  tick();
  expect(required(postMessage.mock.calls[1])[0].dwell).toMatchObject({
    prn: 7,
    end: 131072
  });
  expect(required(postMessage.mock.calls[1])[1]).toEqual([
    required(postMessage.mock.calls[1])[0].dwell.iq.buffer
  ]);
  for (let i = 0; i < 40; i++) {
    tick();
  }
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(live.limited).toBe(true);
  reply({type: "progress", cells: 4, elapsedMs: 23, limited: false});
  expect(native.search_progress).not.toHaveBeenCalled();
  expect(tick()?.elapsedMs).toBe(23);
  expect(native.search_window).toHaveBeenCalledTimes(1);
  expect(required(postMessage.mock.calls[2])[0].dwell).toBeUndefined();
  native.search_progress.mockReturnValueOnce(false);
  reply({
    type: "progress",
    cells: 1,
    result: "peak",
    elapsedMs: 1,
    limited: false
  });
  tick();
  expect(native.search_progress).toHaveBeenLastCalledWith(1, "peak");
  expect(native.search_window).toHaveBeenCalledTimes(2);
  live.dispose();
  expect(terminate).toHaveBeenCalledTimes(1);
});

it("signals a stuck worker so the decoder can resume inline search", () => {
  const now = vi.spyOn(performance, "now").mockReturnValue(0);
  const {tick, live} = makeSearch();
  now.mockReturnValue(5001);
  expect(tick).toThrow(/timed out/);
  live.dispose();
});
