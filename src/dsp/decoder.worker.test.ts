import type * as pluginsModule from "./plugins";
import {afterEach, expect, it, vi} from "vitest";
import {defaults} from "../model";
import type {DecoderRequest} from "./decoder-protocol";

const speech = vi.hoisted(() => vi.fn<(enabled: boolean) => void>());
const created = vi.hoisted(() => ({count: 0, disposed: 0}));
vi.mock("./plugins", () => ({
  createDecoder: vi.fn<typeof pluginsModule.createDecoder>(async () => {
    created.count++;
    return {
      process: () => [],
      setSpeechEnabled: speech,
      dispose: () => {
        created.disposed++;
      }
    };
  })
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
it("recreates decoders on gaps and sample-rate changes with the current speech setting", async () => {
  const surface: {
    onmessage?: (e: {data: DecoderRequest & {id: number}}) => void;
  } = {};
  const send = vi.fn<(message: unknown, transfer?: Transferable[]) => void>();
  vi.stubGlobal("self", surface);
  vi.stubGlobal("postMessage", send);
  await import("./decoder.worker");
  let id = 0;
  const dispatch = async (data: DecoderRequest) => {
    const request = ++id;
    surface.onmessage!({data: {...data, id: request}});
    const transferList = expect.any(Array);
    await vi.waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({id: request, type: "done"}),
        ...(data.type === "process" ? [transferList] : [])
      )
    );
  };
  const configure: DecoderRequest = {
    type: "configure",
    settings: {...defaults, decoder: "meteor"},
    policy: {defaultListen: true, rules: []},
    monitor: null,
    multiplex: false,
    input: {format: "cu8", sampleRate: 2400000}
  };
  await dispatch(configure);
  await dispatch({
    type: "process",
    firstSample: 0,
    data: new ArrayBuffer(20)
  });
  await dispatch({
    type: "process",
    firstSample: 10,
    data: new ArrayBuffer(14)
  });
  expect(created).toEqual({count: 1, disposed: 0});
  await dispatch({
    type: "process",
    firstSample: 40,
    data: new ArrayBuffer(20)
  });
  expect(created).toEqual({count: 2, disposed: 1});
  await dispatch({
    ...configure,
    input: {format: "cs16", sampleRate: 187500}
  });
  await dispatch({
    type: "process",
    firstSample: 0,
    data: new ArrayBuffer(28)
  });
  await dispatch({
    type: "process",
    firstSample: 7,
    data: new ArrayBuffer(12)
  });
  expect(created).toEqual({count: 3, disposed: 2});
  await dispatch({
    ...configure,
    settings: {...defaults, decoder: "nxdn", bandwidth: 6250}
  });
  await dispatch({type: "speech-options", enabled: true});
  await dispatch({type: "process", firstSample: 0, data: new ArrayBuffer(20)});
  speech.mockClear();
  await dispatch({type: "process", firstSample: 40, data: new ArrayBuffer(20)});
  expect(speech).toHaveBeenCalledWith(true);
});
