import {report, type Acceleration, type Decision} from "../gpu/runtime";
import type {GpsReceiver} from "../wasm/gps";

export interface SearchInit {
  type: "init";
  compiled: WebAssembly.Module;
  acceleration?: Acceleration | undefined;
  engine: "simd" | "scalar";
  config: string;
  sampleRate: number;
}
export interface SearchRequest {
  type: "search";
  limit: number;
  budgetMs: number;
  dwell?: {
    prn: number;
    end: number;
    checkHz?: number | undefined;
    iq: Float32Array;
  };
}
export interface SearchReply {
  type: "progress";
  cells: number;
  acceleration?: Decision[] | undefined;
  startedMs: number;
  elapsedMs: number;
  limited: boolean;
  result?: string | undefined;
}
type Response = SearchReply | {type: "ready"} | {type: "error"; reason: string};

/** One outstanding work request at most. No polling loop and no queued IQ.
 * Worker callbacks never touch native state. Commit results on RF boundaries. */
export class LiveSearch {
  private worker: Worker | undefined;
  private ready = false;
  private sent: number | undefined;
  private reply: SearchReply | undefined;
  private continuing = false;
  private failed?: string;
  limited = false;
  cells = 0;
  budgetMs = 0;
  constructor(init: SearchInit) {
    try {
      const worker = new Worker(
        new URL("./gps-search.worker.ts", import.meta.url),
        {
          type: "module",
          name: "gps-acquisition"
        }
      );
      this.worker = worker;
      worker.onerror = (event) => {
        event.preventDefault();
        this.failed = event.message || "Acquisition worker failed";
      };
      worker.onmessageerror = () => {
        this.failed = "Invalid acquisition message";
      };
      worker.onmessage = ({data}: MessageEvent<Response>) => {
        if (data.type === "ready") {
          this.ready = true;
          this.sent = undefined;
        } else if (data.type === "error") {
          this.failed = data.reason;
        } else {
          data.acceleration?.forEach(report);
          this.reply = data;
        }
      };
      this.sent = performance.now();
      worker.postMessage(init);
    } catch (error) {
      this.failed = String(error);
    }
  }
  tick(
    native: GpsReceiver,
    end: number,
    rfMs: number,
    limit: number
  ): SearchReply | undefined {
    if (this.failed) {
      throw Error(this.failed);
    }
    this.cells = 0;
    if (this.sent !== undefined && !this.reply) {
      if (performance.now() - this.sent > 5000) {
        throw Error("GPS acquisition worker timed out");
      }
      this.limited = true;
      return;
    }
    if (!this.ready || !this.worker) {
      return;
    }
    const reply = this.reply;
    if (reply) {
      this.reply = undefined;
      this.sent = undefined;
      this.cells = reply.cells;
      this.limited = reply.limited;
      this.continuing = native.search_progress(reply.cells, reply.result);
    }
    this.budgetMs = Math.min(12, rfMs * 0.5);
    const request: SearchRequest = {
      type: "search",
      limit,
      budgetMs: this.budgetMs
    };
    if (!this.continuing) {
      const iq = native.search_window();
      if (!iq) {
        this.limited = false;
        return reply;
      }
      request.dwell = {
        prn: native.search_prn(),
        end,
        checkHz: native.verify_hz(),
        iq
      };
    }
    this.sent = performance.now();
    this.worker.postMessage(
      request,
      request.dwell ? [request.dwell.iq.buffer as ArrayBuffer] : []
    );
    return reply;
  }
  dispose(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.reply = undefined;
  }
}
