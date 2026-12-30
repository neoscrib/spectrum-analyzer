import {afterEach, expect, it, vi} from "vitest";
import {openHackrf} from "./hackrf";
import {BridgeConnection, openBridge} from "./soapy";
import {
  defaultSource,
  sourceDefaults,
  validateReceiver,
  validateSourceDecoder
} from "./model";
import {defaults} from "../model";
import {captureMetadata} from "../recording/model";
afterEach(() => {
  vi.unstubAllGlobals();
  FakeSocket.format = "cu8";
});
function hackrf() {
  const commands: {
    direction: string;
    request: number;
    value: number;
    index: number;
    bytes: Uint8Array;
  }[] = [];
  const device = {
    opened: false,
    configuration: null as null | {configurationValue: number},
    productName: "HackRF One",
    open: vi.fn<USBDevice["open"]>(async () => {
      device.opened = true;
    }),
    selectConfiguration: vi.fn<USBDevice["selectConfiguration"]>(
      async (n: number) => {
        device.configuration = {configurationValue: n};
      }
    ),
    claimInterface: vi.fn<USBDevice["claimInterface"]>(async () => {}),
    releaseInterface: vi.fn<USBDevice["releaseInterface"]>(async () => {}),
    close: vi.fn<USBDevice["close"]>(async () => {
      device.opened = false;
    }),
    controlTransferOut: vi.fn<USBDevice["controlTransferOut"]>(
      async (s, data?: ArrayBuffer) => {
        commands.push({
          direction: "out",
          ...s,
          bytes: new Uint8Array(data ?? new ArrayBuffer(0)).slice()
        });
        return {status: "ok", bytesWritten: data?.byteLength ?? 0};
      }
    ),
    controlTransferIn: vi.fn<USBDevice["controlTransferIn"]>(async (s) => {
      commands.push({direction: "in", ...s, bytes: new Uint8Array(0)});
      return {status: "ok", data: new DataView(new Uint8Array([1]).buffer)};
    }),
    transferIn: vi.fn<USBDevice["transferIn"]>(
      async (_endpoint, size: number) => ({
        status: "ok",
        data: new DataView(
          Uint8Array.from({length: size}, (_, i) => i % 256).buffer
        )
      })
    )
  };
  const usb = {
    requestDevice: vi.fn<() => Promise<typeof device>>(async () => device)
  };
  return {device, commands, usb: usb as unknown as USB};
}
it("configures HackRF receive requests and converts every signed 8-bit value exactly", async () => {
  const {device, commands, usb} = hackrf();
  const source = await openHackrf(usb);
  await source.configure({center: 5123456789, gain: 26, ppm: 0});
  const rate = commands.find((c) => c.request === 6)!.bytes;
  expect(new DataView(rate.buffer).getUint32(0, true)).toBe(2400000);
  expect(new DataView(rate.buffer).getUint32(4, true)).toBe(1);
  const tune = commands.find((c) => c.request === 16)!.bytes;
  expect(new DataView(tune.buffer).getUint32(0, true)).toBe(5123);
  expect(new DataView(tune.buffer).getUint32(4, true)).toBe(456789);
  expect(
    commands
      .filter((c) => c.direction === "in" && [19, 20].includes(c.request))
      .map((c) => [c.request, c.index])
  ).toEqual([
    [19, 24],
    [20, 2]
  ]);
  expect(commands.filter((c) => c.request === 1).map((c) => c.value)).toEqual([
    0, 1
  ]);
  expect(
    commands
      .filter((c) => c.request === 17 || c.request === 23)
      .every((c) => c.value === 0)
  ).toBe(true);
  const data = new Uint8Array((await source.readSamples(128)).data);
  expect([...data]).toEqual(
    Array.from({length: 256}, (_, i) => (i + 128) % 256)
  );
  await source.close();
  await source.close();
  expect(commands.filter((c) => c.request === 1).map((c) => c.value)).toEqual([
    0, 1, 0
  ]);
  expect(device.close).toHaveBeenCalledOnce();
});
it("rejects unsupported controls, failed gain requests and short HackRF samples", async () => {
  const {device, usb} = hackrf();
  const source = await openHackrf(usb);
  await expect(
    source.configure({center: 100e6, gain: null, ppm: 0})
  ).rejects.toThrow(/gain/);
  await expect(
    source.configure({center: 100e6, gain: 24, ppm: 1})
  ).rejects.toThrow(/PPM/);
  device.controlTransferIn.mockResolvedValueOnce({
    status: "ok",
    data: new DataView(new Uint8Array([0]).buffer)
  });
  await expect(
    source.configure({center: 100e6, gain: 24, ppm: 0})
  ).rejects.toThrow(/rejected/);
  device.transferIn.mockResolvedValueOnce({
    status: "ok",
    data: new DataView(new ArrayBuffer(2))
  });
  await expect(source.readSamples(128)).rejects.toThrow(/short block/);
  await source.close();
});
it("identifies HackRF Pro and programs a full 20 MSPS capture and matching wideband filter", async () => {
  const {device, commands, usb} = hackrf();
  device.controlTransferIn.mockImplementation(async (s) => {
    commands.push({direction: "in", ...s, bytes: new Uint8Array(0)});
    return {
      status: "ok",
      data: new DataView(new Uint8Array([s.request === 14 ? 5 : 1]).buffer)
    };
  });
  const source = await openHackrf(usb, 20000000);
  expect(source.info).toMatchObject({
    name: "HackRF Pro",
    minHz: 100000,
    sampleRate: 20000000,
    nativeRate: 20000000
  });
  await source.configure({
    center: 600e6,
    gain: 26,
    ppm: 0,
    sampleRate: 20000000
  });
  const rate = commands.find((c) => c.request === 6)!.bytes;
  expect(new DataView(rate.buffer).getUint32(0, true)).toBe(20000000);
  const filter = commands.find((c) => c.request === 7)!;
  expect(filter.value + filter.index * 65536).toBe(15000000);
  expect(commands.some((c) => c.request === 53 && c.value === 0)).toBe(true);
  await expect(
    source.configure({center: 600e6, gain: 26, ppm: 0, sampleRate: 8000000})
  ).rejects.toThrow(/Reconnect/);
  await source.close();
});
it("validates actual hardware ranges independently of normalized decoder sample rate", () => {
  const hf = {
    ...sourceDefaults("soapy"),
    nativeRate: 768000,
    minHz: 500000,
    maxHz: 31e6,
    frequencyRanges: [
      [500000, 31e6],
      [60e6, 260e6]
    ] as [number, number][]
  };
  expect(() => validateReceiver({center: 40e6, gain: 20, ppm: 0}, hf)).toThrow(
    /tuning range/
  );
  expect(() =>
    validateSourceDecoder(
      {
        ...defaults,
        center: 25e6,
        channel: 25e6,
        decoder: "am",
        bandwidth: 10000
      },
      hf
    )
  ).not.toThrow();
  expect(() =>
    validateSourceDecoder(
      {
        ...defaults,
        center: 25e6,
        channel: 25.5e6,
        decoder: "am",
        bandwidth: 10000
      },
      hf
    )
  ).toThrow(/capture/);
  expect(() =>
    validateSourceDecoder(
      {
        ...defaults,
        center: 100e6,
        channel: 100e6,
        decoder: "p25",
        bandwidth: 12500
      },
      hf
    )
  ).toThrow(/2.4 MSPS/);
});
it("records source identity, original format/rate and conversion without claiming native high-bit-depth IQ", () => {
  const receiver = {
    ...sourceDefaults("soapy"),
    name: "Airspy",
    nativeRate: 6e6
  };
  const global = JSON.parse(
    captureMetadata(
      {
        filename: "radio.cu8",
        settings: defaults,
        source: "live",
        startedAt: "2026-11-25T00:00:00Z",
        receiver
      },
      4800000,
      "stop"
    )
  ).global;
  expect(global["core:hw"]).toBe("Airspy (WebSocket)");
  expect(global["spectrum:receiver"].nativeRate).toBe(6e6);
  expect(global["core:datatype"]).toBe("cu8");
  expect(global["core:description"]).toContain("8-bit quantization");
});

class FakeSocket {
  static format: "cu8" | "cs16" | "cf32" = "cu8";
  static last: FakeSocket;
  onopen?: () => void;
  onerror?: () => void;
  onclose?: () => void;
  onmessage?: (event: {data: unknown}) => void;
  binaryType = "";
  close = vi.fn<() => void>();
  send = vi.fn<(raw: string) => void>((raw: string) => {
    const {id, type} = JSON.parse(raw);
    queueMicrotask(() => {
      const response = () => {
        if (type === "configure") {
          return {
            generation: 1,
            info: sourceDefaults("soapy", FakeSocket.format)
          };
        }
        if (type === "open") {
          return sourceDefaults("soapy", FakeSocket.format);
        }
        return {};
      };
      return this.onmessage?.({
        data: JSON.stringify({
          id,
          type: "result",
          result: response()
        })
      });
    });
  });
  constructor() {
    FakeSocket.last = this;
    queueMicrotask(() => this.onopen?.());
  }
  iq(sequence: number, generation = 1, payload = new Uint8Array([1, 2, 3, 4])) {
    const data = new ArrayBuffer(16 + payload.length);
    const h = new DataView(data);
    h.setUint32(0, 0x53495131, false);
    h.setUint32(4, sequence, true);
    h.setUint32(
      8,
      payload.length / {cu8: 2, cs16: 4, cf32: 8}[FakeSocket.format],
      true
    );
    h.setUint32(12, generation, true);
    new Uint8Array(data, 16).set(payload);
    this.onmessage?.({data});
  }
}
it("rejects bridge sequence gaps, ignores old retune generations and resolves pending reads on disconnect", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  const connection = new BridgeConnection({...defaultSource, kind: "soapy"});
  await connection.configure({center: 100e6, gain: 20, ppm: 0});
  const first = connection.readSamples();
  FakeSocket.last.iq(99, 0); // Discard old-frequency data.
  FakeSocket.last.iq(0);
  expect([...new Uint8Array((await first).data)]).toEqual([1, 2, 3, 4]);
  const next = connection.readSamples();
  FakeSocket.last.iq(2);
  await expect(next).rejects.toThrow(/sequence gap/);
  await expect(connection.readSamples()).rejects.toThrow(/sequence gap/);
  expect(FakeSocket.last.close).toHaveBeenCalled();
});
it("stops a bounded bridge queue instead of silently dropping IQ", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  const connection = new BridgeConnection({...defaultSource, kind: "soapy"});
  await connection.configure({center: 100e6, gain: 20, ppm: 0});
  for (let i = 0; i < 9; i++) {
    FakeSocket.last.iq(i);
  }
  await expect(connection.readSamples()).rejects.toThrow(/overflow/);
});
it("rejects an older bridge that silently returns CU8 for a requested higher-resolution stream", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  await expect(
    openBridge({...defaultSource, kind: "soapy", iqFormat: "cf32"})
  ).rejects.toThrow(/requested IQ format/);
  expect(FakeSocket.last.close).toHaveBeenCalled();
});
it.each(["cs16", "cf32"] as const)(
  "passes %s bridge bytes unchanged and rejects format changes during reception",
  async (format) => {
    vi.stubGlobal("WebSocket", FakeSocket);
    FakeSocket.format = format;
    const connection = new BridgeConnection({
      ...defaultSource,
      kind: "soapy"
    });
    await connection.configure({center: 100e6, gain: 20, ppm: 0});
    const payload = new Uint8Array(
      format === "cs16"
        ? new Int16Array([-1, 2345, -32768, 32767]).buffer
        : new Float32Array([0.001, -0.0007, 0.5, -0.25]).buffer
    );
    const read = connection.readSamples();
    FakeSocket.last.iq(0, 1, payload);
    expect(new Uint8Array((await read).data)).toEqual(payload);
    const pending = connection.readSamples();
    FakeSocket.last.onmessage?.({
      data: JSON.stringify({
        type: "info",
        info: sourceDefaults("soapy", "cu8")
      })
    });
    await expect(pending).rejects.toThrow(/format changed/);
    expect(FakeSocket.last.close).toHaveBeenCalled();
  }
);
