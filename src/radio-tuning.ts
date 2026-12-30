import {validateSourceDecoder} from "./sources/model";
import {validateSettings, type Settings} from "./model";
import type {NfmMonitorConfig} from "./presets/model";
import type {SearchDwell} from "./find-frequency/model";
import type {RadioRuntime} from "./radio-runtime";
import {configure} from "./radio-worker";

export const measureFrequency = async (
  runtime: RadioRuntime,
  settings: Settings,
  usableRate: number,
  seconds: number,
  signal: AbortSignal,
  onSettled: () => void = () => {},
  reactionSeconds = 0
): Promise<SearchDwell> => {
  if (runtime.source !== "live" || !runtime.running) {
    throw Error("Connect a receiver before finding a frequency.");
  }
  if (runtime.searchMeasurement) {
    throw Error("A search measurement is already running.");
  }
  signal.throwIfAborted();
  await runtime.session.update({...settings, decoder: "none"});
  signal.throwIfAborted();
  const id = ++runtime.searchId;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const abort = () =>
    runtime.searchMeasurement?.id === id &&
    runtime.searchMeasurement.reject(Error("Search canceled."));
  try {
    return await new Promise<SearchDwell>((resolve, reject) => {
      runtime.searchMeasurement = {
        id,
        settled: false,
        onSettled,
        resolve,
        reject
      };
      signal.addEventListener("abort", abort, {once: true});
      timer = setTimeout(
        () =>
          reject(
            Error(
              "Not enough receiver samples arrived to complete this measurement. Reconnect and try again."
            )
          ),
        (seconds + reactionSeconds + 12) * 1000
      );
      runtime.post({
        type: "search-measure",
        command: {
          id,
          revision: runtime.revision,
          usableRate,
          seconds,
          reactionSeconds
        }
      });
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    runtime.searchMeasurement = undefined;
    runtime.post({type: "search-measure", command: null});
  }
};

export const update = async (
  runtime: RadioRuntime,
  settings: Settings,
  monitor: NfmMonitorConfig | null = null
): Promise<void> => {
  validateSettings(settings);
  if (runtime.device) {
    validateSourceDecoder(settings, runtime.device.info);
  }
  if (!runtime.running) {
    throw Error("Start a source before adjusting it.");
  }
  if (runtime.source === "replay") {
    throw Error("Stop replay before changing receiver or decoder settings.");
  }
  await runtime.session.stopRecording(
    "Receiver or decoder configuration changed"
  );
  if (!runtime.running) {
    throw Error("Reception stopped.");
  }
  if (runtime.source === "test") {
    configure(runtime, settings, monitor);
    return;
  }
  return new Promise<void>((resolve, reject) =>
    runtime.commands.push({settings, monitor, resolve, reject})
  );
};

export const recenterP25 = async (
  runtime: RadioRuntime,
  center: number
): Promise<void> => {
  if (!runtime.running || runtime.settings?.decoder !== "p25") {
    throw Error("Start P25 Trunking reception before auto-centering.");
  }
  return recenterTrunk(runtime, {...runtime.settings, center});
};

export const recenterDmr = async (
  runtime: RadioRuntime,
  center: number,
  channel: number
): Promise<void> => {
  if (
    !runtime.running ||
    runtime.settings?.decoder !== "dmr" ||
    runtime.source !== "live"
  ) {
    throw Error("Start live DMR reception before following a repeater.");
  }
  const settings = {...runtime.settings, center, channel};
  if (runtime.device) {
    validateSourceDecoder(settings, runtime.device.info);
  }
  return recenterTrunk(runtime, settings);
};

const recenterTrunk = async (
  runtime: RadioRuntime,
  settings: Settings
): Promise<void> => {
  if (
    runtime.recentering ||
    runtime.commands.length ||
    (runtime.recorder &&
      ["recording", "saving"].includes(runtime.recorder.state.phase))
  ) {
    throw Error(
      "Auto-centering pauses during recording and other receiver changes."
    );
  }
  validateSettings(settings);
  runtime.recentering = true;
  try {
    if (runtime.source === "test") {
      configure(runtime, settings, null, true);
      return;
    }
    await new Promise<void>((resolve, reject) =>
      runtime.commands.push({
        settings,
        monitor: null,
        recenter: true,
        resolve,
        reject
      })
    );
  } finally {
    runtime.recentering = false;
  }
};
