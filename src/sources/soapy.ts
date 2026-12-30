import {
  type RadioSource,
  type ReceiverInfo,
  type ReceiverSettings,
  type SourceOptions,
  validateReceiver
} from "./model";

import {iqStride} from "../meteor/input";
import {
  checkedInfo,
  bridgeMessage,
  bridgeReceivers,
  configuration,
  type BridgeReceiver
} from "./bridge-protocol";

export type {BridgeReceiver} from "./bridge-protocol";
export class BridgeConnection {
  onInfo?: (info: ReceiverInfo) => void;
  private socket: WebSocket;
  private id = 0;
  private requests = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private queue: ArrayBuffer[] = [];
  private reads: {
    resolve: (value: {data: ArrayBuffer}) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }[] = [];
  private failure?: Error;
  private generation = 0;
  private sequence = 0;
  private stride = 2;
  readonly ready: Promise<void>;
  constructor(options: SourceOptions) {
    const url = new URL(options.url);
    if (
      !["ws:", "wss:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      throw Error(
        "Enter a ws:// or wss:// bridge URL without embedded credentials."
      );
    }
    this.socket = new WebSocket(url);
    this.socket.binaryType = "arraybuffer";
    this.ready = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.fail(Error("SDR bridge connection timed out."));
        reject(this.failure);
      }, 8000);
      this.socket.onopen = () => {
        clearTimeout(timeout);
        resolve();
      };
      this.socket.onerror = () => {
        clearTimeout(timeout);
        const error = Error(
          "Cannot reach the SDR bridge. Check its URL, TLS certificate and allowed app origin."
        );
        this.fail(error);
        reject(error);
      };
      this.socket.onclose = () => {
        clearTimeout(timeout);
        const error = Error("SDR bridge disconnected.");
        this.fail(error);
        reject(error);
      };
    });
    this.socket.onmessage = ({data}) => {
      try {
        if (typeof data === "string") {
          const message = bridgeMessage(data);
          if (message.type === "info") {
            const info = message.info;
            if (this.generation && iqStride(info.format) !== this.stride) {
              throw Error(
                "Bridge IQ format changed during reception; reconnect before changing formats."
              );
            }
            this.onInfo?.(info);
            return;
          }
          const request = this.requests.get(message.id);
          if (!request) {
            return;
          }
          clearTimeout(request.timer);
          this.requests.delete(message.id);
          if (message.error) {
            request.reject(Error(message.error));
          } else {
            request.resolve(message.result);
          }
        } else {
          if (
            !(data instanceof ArrayBuffer) ||
            data.byteLength < 18 ||
            data.byteLength > 65536 * this.stride + 16
          ) {
            throw Error("Invalid SDR bridge IQ block.");
          }
          const header = new DataView(data);
          if (
            header.getUint32(0, false) !== 0x53495131 ||
            header.getUint32(8, true) * this.stride !== data.byteLength - 16 ||
            header.getUint32(8, true) === 0
          ) {
            throw Error("Invalid SDR bridge IQ header.");
          }
          if (header.getUint32(12, true) !== this.generation) {
            return;
          }
          if (header.getUint32(4, true) !== this.sequence) {
            throw Error("SDR bridge sample sequence gap; reception stopped.");
          }
          this.sequence = (this.sequence + 1) >>> 0;
          const block = data.slice(16);
          const read = this.reads.shift();
          if (read) {
            clearTimeout(read.timer);
            read.resolve({data: block});
          } else {
            if (this.queue.length >= 8) {
              throw Error(
                "SDR bridge input overflow; reception stopped to preserve sample continuity."
              );
            }
            this.queue.push(block);
          }
        }
      } catch (e) {
        this.fail(e instanceof Error ? e : Error(String(e)));
      }
    };
  }
  private fail(error: Error) {
    this.failure ??= error;
    for (const request of this.requests.values()) {
      clearTimeout(request.timer);
      request.reject(this.failure);
    }
    this.requests.clear();
    for (const read of this.reads.splice(0)) {
      clearTimeout(read.timer);
      read.reject(this.failure);
    }
    this.queue = [];
    this.socket.close();
  }
  async request(
    type: string,
    fields: Record<string, unknown> = {}
  ): Promise<unknown> {
    await this.ready;
    if (this.failure) {
      throw this.failure;
    }
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.requests.delete(id);
          const error = Error("SDR bridge command timed out.");
          reject(error);
          this.fail(error);
        },
        type === "close" ? 3000 : 12000
      );
      this.requests.set(id, {resolve, reject, timer});
      this.socket.send(JSON.stringify({type, id, ...fields}));
    });
  }
  async configure(settings: ReceiverSettings): Promise<ReceiverInfo> {
    const {info, generation} = configuration(
      await this.request("configure", {...settings})
    );
    if (this.generation && iqStride(info.format) !== this.stride) {
      const error = Error(
        "Bridge IQ format changed during reception; reconnect before changing formats."
      );
      this.fail(error);
      throw error;
    }
    this.generation = generation;
    this.sequence = 0;
    this.queue = [];
    this.stride = iqStride(info.format);
    return info;
  }
  readSamples(): Promise<{data: ArrayBuffer}> {
    if (this.failure) {
      return Promise.reject(this.failure);
    }
    const data = this.queue.shift();
    if (data) {
      return Promise.resolve({data});
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.fail(Error("SDR bridge stopped delivering IQ samples.")),
        4000
      );
      this.reads.push({resolve, reject, timer});
    });
  }
  async close(): Promise<void> {
    if (!this.failure) {
      try {
        await this.request("close");
      } catch {
        /* Disconnect still releases the receiver. */
      }
    }
    this.fail(Error("Receiver stopped."));
  }
}
export const openBridge = async (
  options: SourceOptions,
  sampleRate = 2400000,
  extra: Record<string, number> = {}
): Promise<RadioSource> => {
  const connection = new BridgeConnection(options);
  try {
    const source: RadioSource = {
      info: checkedInfo(
        await connection.request("open", {
          args: options.args,
          token: options.token ?? "",
          sampleRate,
          ...(options.kind === "soapy"
            ? {format: options.iqFormat ?? "cu8"}
            : {}),
          ...extra
        })
      ),
      async configure(s) {
        validateReceiver(s, source.info);
        source.info = await connection.configure(s);
      },
      readSamples: () => connection.readSamples(),
      close: () => connection.close()
    };
    if (
      options.kind === "soapy" &&
      source.info.format !== (options.iqFormat ?? "cu8")
    ) {
      throw Error(
        "The bridge did not provide the requested IQ format. Update the bridge or select CU8 output."
      );
    }
    connection.onInfo = (info) => {
      source.info = info;
      source.onInfo?.(info);
    };
    return source;
  } catch (error) {
    await connection.close();
    throw error;
  }
};
export const discoverBridge = async (
  options: SourceOptions
): Promise<BridgeReceiver[]> => {
  const connection = new BridgeConnection(options);
  try {
    const result = await connection.request("list", {
      token: options.token ?? ""
    });
    return bridgeReceivers(result);
  } finally {
    await connection.close();
  }
};
