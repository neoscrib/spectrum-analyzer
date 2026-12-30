import type * as gpsModule from "../gpu/gps";
import {drainReports} from "../gpu/runtime";
import {Trial} from "../gpu/trial";
import type {GpsOptions} from "../gps/model";
import type {SearchInit, SearchRequest, SearchReply} from "./gps-search";
import type {GpsSearch} from "../wasm/gps";

let trial: Trial<Awaited<ReturnType<typeof gpsModule.gpsKernel>>> | undefined;
let bin = 0;
let bins = 0;
let upload = true;
let search: GpsSearch;
self.onmessage = async ({data}: MessageEvent<SearchInit | SearchRequest>) => {
  try {
    if (data.type === "init") {
      const module =
        data.engine === "simd"
          ? await import("../wasm/gps_simd")
          : await import("../wasm/gps");
      module.initSync({module: data.compiled});
      search = new module.GpsSearch(data.config, data.sampleRate);
      const cfg = JSON.parse(data.config) as GpsOptions;
      bins = 1 + Math.floor((2 * cfg.dopplerMaxHz) / cfg.dopplerStepHz);
      if (data.acceleration && data.acceleration !== "cpu") {
        trial = new Trial(
          data.acceleration,
          "GPS " + cfg.signal.toUpperCase() + " acquisition per cell",
          async (hw) =>
            (await import("../gpu/gps")).gpsKernel(hw, data.sampleRate, cfg)
        );
      }
      postMessage({type: "ready"});
      return;
    }
    const start = performance.now();
    if (data.dwell) {
      const {prn, end, checkHz, iq} = data.dwell;
      search.begin(prn, end, checkHz, iq);
      bin = checkHz === undefined ? 0 : bins;
      upload = true;
    }
    let result: string | undefined;
    let cells = 0;
    // Only the broad search is batched. Verify each candidate in WASM
    // on an independent dwell, just as in replay and single-worker mode.
    const kernel = trial?.ready;
    if (kernel && bin < bins) {
      try {
        const count = Math.min(data.limit, kernel.limit, bins - bin);
        const values = await kernel.run(
          bin,
          count,
          upload ? search.spectra() : undefined
        );
        result = search.correlations(values);
        upload = false;
        cells = count;
        trial?.record("gpu", start, (performance.now() - start) / cells);
      } catch (error) {
        // No progress was committed. Retry this same cell in the CPU loop.
        trial?.fail(error);
      }
    }
    if (!cells) {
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

      if (bin < bins) {
        trial?.record("cpu", start, (performance.now() - start) / cells);
      }
    }
    bin += cells;
    postMessage({
      type: "progress",
      acceleration: drainReports(),
      cells,
      result,
      startedMs: performance.timeOrigin + start,
      elapsedMs: performance.now() - start,
      limited: !result && cells < data.limit
    } satisfies SearchReply);
  } catch (error) {
    postMessage({type: "error", reason: String(error)});
  }
};
