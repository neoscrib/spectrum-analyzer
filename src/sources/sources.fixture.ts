import {afterEach, vi, type Mock} from "vitest";
import {sourceDefaults} from "./model";

afterEach(() => {
  vi.unstubAllGlobals();
  FakeSocket.format = "cu8";
});

type DeviceMethods =
  | "open"
  | "selectConfiguration"
  | "claimInterface"
  | "releaseInterface"
  | "close"
  | "controlTransferIn"
  | "controlTransferOut"
  | "transferIn";
type TestDevice = {[K in DeviceMethods]: Mock<USBDevice[K]>} & {
  opened: boolean;
  configuration: null | {configurationValue: number};
  productName: string;
};
interface UsbCommand {
  direction: string;
  request: number;
  value: number;
  index: number;
  bytes: Uint8Array;
}
interface HackrfFixture {
  device: TestDevice;
  commands: UsbCommand[];
  usb: USB;
}
export const hackrf = (): HackrfFixture => {
  const commands: UsbCommand[] = [];
  const device: TestDevice = {
    opened: false,
    configuration: null,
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
};

export class FakeSocket {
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
  iq(
    sequence: number,
    generation = 1,
    payload = new Uint8Array([1, 2, 3, 4])
  ): void {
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
