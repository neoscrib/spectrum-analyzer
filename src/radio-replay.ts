import type {ReplayOptions} from "./meteor/types";
import {replayRange} from "./meteor/replay";
import type {IqSource} from "./meteor/iq";
import {SAMPLE_RATE, validateSettings, type Settings} from "./model";
import type {RadioRuntime} from "./radio-runtime";
import {init} from "./radio-worker";

export const replay = async (
  runtime: RadioRuntime,
  file: File,
  source: IqSource,
  settings: Settings,
  options: ReplayOptions
): Promise<void> => {
  validateSettings(settings);
  if (runtime.running || runtime.worker || runtime.device || runtime.stopping) {
    throw Error("Stop the current source before replaying IQ.");
  }
  if (
    settings.decoder !== "meteor" &&
    ![
      "none",
      "am",
      "nfm",
      "wfm",
      "adsb",
      "gps",
      "goes",
      "nxdn",
      "dmr",
      "ais"
    ].includes(settings.decoder)
  ) {
    throw Error(
      "Select Spectrum only, Meteor-M, AM, NFM, WFM, ADS-B, GPS, GOES, DMR, NXDN or AIS for IQ replay."
    );
  }
  if (
    settings.decoder !== "meteor" &&
    settings.decoder !== "none" &&
    settings.decoder !== "gps" &&
    settings.decoder !== "ais" &&
    settings.decoder !== "goes" &&
    (source.format !== "cu8" || source.sampleRate !== SAMPLE_RATE)
  ) {
    throw Error("This decoder's IQ replay requires CU8 at 2.4 MSPS.");
  }
  const range = replayRange(source, options);
  try {
    await init(runtime, settings, null, {
      format: source.format,
      sampleRate: source.sampleRate,
      replay: options,
      referenceTime: source.referenceTime,
      metadata: source.metadata
    });
    runtime.source = "replay";
    runtime.running = true;
    runtime.replayState = {
      phase: "playing",
      name: file.name,
      bytes: 0,
      total: range.length,
      seconds: 0,
      sampleRate: source.sampleRate
    };
    runtime.session.onReplay(runtime.replayState);
    runtime.loop = replayLoop(runtime, file, range, options.fast ?? false);
  } catch (error) {
    await runtime.session.stop();
    throw error;
  }
};

const replayLoop = async (
  runtime: RadioRuntime,
  file: File,
  range: {offset: number; length: number; stride: number},
  fast = false
): Promise<void> => {
  let lastProgress = performance.now();
  let deadline = performance.now();
  try {
    for (
      let at = 0;
      at < range.length && runtime.running;
      at += 65536 * range.stride
    ) {
      const end = Math.min(range.length, at + 65536 * range.stride);
      const data = await file
        .slice(range.offset + at, range.offset + end)
        .arrayBuffer();
      if (!runtime.running) {
        break;
      }
      await replayBlock(runtime, data);
      if (
        runtime.settings?.decoder !== "meteor" &&
        !(
          fast &&
          (runtime.settings?.decoder === "nxdn" ||
            runtime.settings?.decoder === "dmr" ||
            runtime.settings?.decoder === "ais" ||
            runtime.settings?.decoder === "goes" ||
            runtime.settings?.decoder === "gps")
        )
      ) {
        deadline +=
          ((end - at) / range.stride / runtime.replayState!.sampleRate) * 1000;
        const wait = deadline - performance.now();
        if (wait > 0) {
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
      }
      if (!runtime.running) {
        break;
      }
      runtime.replayState = {
        ...runtime.replayState!,
        bytes: end,
        seconds: end / range.stride / runtime.replayState!.sampleRate
      };
      if (performance.now() - lastProgress >= 180) {
        runtime.session.onReplay(runtime.replayState);
        lastProgress = performance.now();
      }
    }
    if (runtime.running) {
      await replayBlock(runtime, new ArrayBuffer(0)); // Publish the last image tail and statistics.
      if (!runtime.running) {
        return;
      }
      runtime.running = false;
      runtime.gpsDiagnostics?.stop("Replay complete");
      runtime.session.onSpeechEnd("Replay complete");
      runtime.worker?.terminate();
      runtime.worker = undefined;
      runtime.replayState = {...runtime.replayState!, phase: "complete"};
      runtime.session.onReplay(runtime.replayState);
    }
  } catch (error) {
    if (runtime.running) {
      runtime.fail(error instanceof Error ? error.message : String(error));
    }
  }
};

const replayBlock = (
  runtime: RadioRuntime,
  data: ArrayBuffer
): Promise<void> => {
  return new Promise<void>((resolve) => {
    runtime.resumeTest = resolve;
    runtime.busy = true;
    runtime.post({type: "iq", data, revision: runtime.revision}, [data]);
  });
};
