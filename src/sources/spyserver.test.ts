import {required} from "../required.ts";
import {afterEach, expect, it, vi} from "vitest";
import {openSpyServer, spyServerAddress} from "./spyserver";
import {
  defaultSource,
  sourceDefaults,
  validateReceiver,
  validateSourceDecoder,
  type ReceiverInfo
} from "./model";
import {defaults} from "../model";
import {captureMetadata} from "../recording/model";

afterEach(() => vi.unstubAllGlobals());
it("records network sample-rate provenance without labeling gain indexes as dB", () => {
  const metadata = JSON.parse(
    captureMetadata(
      {
        filename: "spyserver.cu8",
        settings: {...defaults, gain: 12},
        source: "live",
        startedAt: "2026-12-01T22:00:00Z",
        receiver: {
          ...sourceDefaults("spyserver"),
          nativeRate: 300000,
          usableBandwidthHz: 250000
        }
      },
      4800000,
      "stop"
    )
  );
  expect(metadata.global["core:sample_rate"]).toBe(2400000);
  expect(metadata.global["spectrum:receiver"].nativeRate).toBe(300000);
  expect(metadata.global["core:description"]).toContain("12 index");
});
it("accepts SpyServer URIs, including IPv6 and the default port, without accepting credentials or web URLs", () => {
  expect(spyServerAddress("sdr://radio.example")).toBe(
    "sdr://radio.example:5555"
  );
  expect(spyServerAddress("sdr://209.99.148.102:5556/")).toBe(
    "sdr://209.99.148.102:5556"
  );
  expect(spyServerAddress("sdr://[2001:4860::1]:5555")).toBe(
    "sdr://[2001:4860::1]:5555"
  );
  for (const address of [
    "https://radio.example",
    "sdr://user:password@radio.example",
    "sdr://radio.example/path",
    "sdr://radio.example?x=1",
    "sdr://radio.example:0",
    "sdr://radio.example:65536"
  ]) {
    expect(() => spyServerAddress(address)).toThrow(/SpyServer|hostname:port/i);
  }
});
it("uses a same-origin WebSocket relay and preserves negotiated receiver capabilities", async () => {
  vi.stubGlobal("location", new URL("https://spectrumsdr.com/"));
  const requests: unknown[] = [];
  const urls: string[] = [];
  const sockets: Socket[] = [];
  class Socket {
    onopen?: () => void;
    onmessage?: (event: {data: string}) => void;
    onclose?: () => void;
    binaryType = "";
    constructor(url: URL | string) {
      sockets.push(this);
      urls.push(String(url));
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      const request = JSON.parse(raw);
      requests.push(request);
      queueMicrotask(() => {
        const response = () => {
          if (request.type === "open") {
            return {
              ...sourceDefaults("spyserver"),
              minHz: 26350000,
              nativeRate: 300000,
              usableBandwidthHz: 250000
            };
          }
          if (request.type === "configure") {
            return {generation: 1, info: sourceDefaults("spyserver")};
          }
          return true;
        };
        return this.onmessage?.({
          data: JSON.stringify({
            id: request.id,
            result: response()
          })
        });
      });
    }
    close() {}
  }
  vi.stubGlobal("WebSocket", Socket);
  const source = await openSpyServer({
    ...defaultSource,
    kind: "spyserver",
    url: "sdr://radio.example:5556",
    token: "not-forwarded"
  });
  expect(urls).toEqual(["wss://spectrumsdr.com/api/spyserver"]);
  expect(requests[0]).toMatchObject({
    type: "open",
    args: "sdr://radio.example:5556",
    token: ""
  });
  expect(source.info.nativeRate).toBe(300000);
  expect(source.info.gain.unit).toBe("index");
  expect(() =>
    validateSourceDecoder(
      {
        ...defaults,
        center: 100000000,
        channel: 100140000,
        bandwidth: 12500,
        decoder: "nfm",
        gain: 12,
        ppm: 0
      },
      source.info
    )
  ).toThrow(/usable capture/);
  const hf = {center: 7200000, gain: 12, ppm: 0};
  expect(() => validateReceiver(hf, source.info)).toThrow(/tuning range/);
  const updated = {...source.info, minHz: 330000};
  const onInfo = vi.fn<(info: ReceiverInfo) => void>();
  source.onInfo = onInfo;
  required(sockets[0]).onmessage?.({
    data: JSON.stringify({type: "info", info: updated})
  });
  expect(onInfo).toHaveBeenCalledWith(updated);
  expect(source.info.minHz).toBe(330000);
  expect(() => validateReceiver(hf, source.info)).not.toThrow();
  await source.close();
});
