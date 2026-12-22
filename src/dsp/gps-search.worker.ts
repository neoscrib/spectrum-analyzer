import type { SearchInit, SearchRequest, SearchReply } from "./gps-search";
import type { GpsSearch } from "../wasm/gps";

let search: GpsSearch;
self.onmessage = async ({ data }: MessageEvent<SearchInit | SearchRequest>) => {
  try {
    if (data.type === "init") {
      const module =
        data.engine === "simd"
          ? await import("../wasm/gps_simd")
          : await import("../wasm/gps");
      module.initSync({ module: data.compiled });
      search = new module.GpsSearch(data.config, data.sampleRate);
      postMessage({ type: "ready" });
      return;
    }
    const start = performance.now();
    if (data.dwell) {
      const { prn, end, checkHz, iq } = data.dwell;
      search.begin(prn, end, checkHz, iq);
    }
    let result: string | undefined,
      cells = 0;
    // At least one complete cell. A slow worker gets no further requests
    // until it answers, so expensive dwells cannot build up a sample queue.
    do {
      result = search.step();
      cells++;
    } while (
      !result &&
      cells < data.limit &&
      performance.now() - start < data.budgetMs
    );
    postMessage({
      type: "progress",
      cells,
      result,
      startedMs: performance.timeOrigin + start,
      elapsedMs: performance.now() - start,
      limited: !result && cells < data.limit,
    } satisfies SearchReply);
  } catch (error) {
    postMessage({ type: "error", reason: String(error) });
  }
};
