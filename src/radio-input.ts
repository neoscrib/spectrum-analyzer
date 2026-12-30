import {stamp} from "./gps/diagnostics";
import {iqStride} from "./meteor/input";
import {liveInput} from "./meteor/model";
import {openSource} from "./sources";
import {
  defaultSource,
  validateSourceDecoder,
  type RadioSource,
  type SourceOptions
} from "./sources/model";
import {SAMPLE_RATE, validateSettings, type Settings} from "./model";
import type {NfmMonitorConfig} from "./presets/model";
import {decoders} from "./decoders";
import {type RadioRuntime, usbError} from "./radio-runtime";

import {init, configure} from "./radio-worker";

export const connect = async (
  runtime: RadioRuntime,
  settings: Settings,
  monitor: NfmMonitorConfig | null = null,
  options: SourceOptions = defaultSource
): Promise<Settings> => {
  validateSettings(settings);
  if (runtime.running || runtime.worker || runtime.device || runtime.stopping) {
    throw Error("Stop the current source before connecting.");
  }
  if (!globalThis.isSecureContext) {
    throw Error(
      "WebUSB requires localhost or HTTPS. Open Spectrum on a secure origin in Chrome or Edge."
    );
  }
  if (["rtl", "hackrf"].includes(options.kind) && !navigator.usb) {
    throw Error(
      "WebUSB is unavailable. Use Chrome or Edge, or connect through the SoapySDR bridge."
    );
  }
  // Keep the chooser in the original user gesture, before initializing WASM/audio.
  const manifest = decoders.find((d) => d.id === settings.decoder);
  const opening =
    options.kind === "spyserver"
      ? openSource(options, settings.sampleRate, {
          bandwidthHz:
            settings.decoder === "none"
              ? 0
              : settings.bandwidth +
                2 * Math.abs(settings.channel - settings.center),
          minSampleRate: manifest?.requirements.minSampleRate ?? 0
        })
      : openSource(options, settings.sampleRate);
  try {
    runtime.rtl = options.kind === "rtl";
    runtime.device = await opening;
    const device = runtime.device;
    device.onInfo = (info) => {
      if (runtime.device === device) {
        runtime.session.onReceiver(info);
      }
    };
    runtime.session.onReceiver(runtime.device.info);
    const caps = runtime.device.info;
    const gain = Math.max(
      caps.gain.min,
      Math.min(caps.gain.max, settings.gain ?? caps.gain.min)
    );
    const steppedGain =
      caps.gain.min +
      Math.round((gain - caps.gain.min) / caps.gain.step) * caps.gain.step;
    settings = {
      ...settings,
      gain:
        settings.gain === null && caps.gain.auto
          ? null
          : Number(
              Math.max(
                caps.gain.min,
                Math.min(caps.gain.max, steppedGain)
              ).toFixed(6)
            ),
      ppm: caps.ppm ? settings.ppm : 0
    };
    validateSourceDecoder(settings, runtime.device.info);
    await init(runtime, settings, monitor, {
      ...liveInput,
      format: runtime.device.info.format,
      sampleRate: runtime.device.info.sampleRate,
      metadata: {
        receiver: runtime.device.info,
        gain: settings.gain,
        ppm: settings.ppm
      }
    });
    await runtime.device.configure(settings);
    runtime.session.onReceiver(runtime.device.info);
    validateSourceDecoder(settings, runtime.device.info);
    runtime.running = true;
    runtime.source = "live";
    runtime.loop = readLoop(runtime, runtime.device);
    return settings;
  } catch (error) {
    await runtime.session.stop();
    throw Error(usbError(error));
  }
};

export const test = async (
  runtime: RadioRuntime,
  settings: Settings,
  monitor: NfmMonitorConfig | null = null
): Promise<void> => {
  validateSettings(settings);
  if (runtime.running || runtime.worker || runtime.stopping) {
    throw Error("Stop the current source first.");
  }
  try {
    await init(runtime, settings, monitor);
    runtime.source = "test";
    runtime.running = true;
    let target = performance.now();
    const tick = () => {
      if (!runtime.running) {
        return;
      }
      if (runtime.busy) {
        // Resume as soon as the in-flight block returns. Skipping this tick
        // would lose an entire block's wall-clock time and starve playback.
        runtime.resumeTest = tick;
        return;
      }
      runtime.busy = true;
      runtime.post({type: "test", revision: runtime.revision});
      target += ((65536 / SAMPLE_RATE) * 1000) / runtime.testSpeed;
      // Slow down rather than accumulate an unbounded synthetic sample queue.
      if (target < performance.now() - 100) {
        target = performance.now();
      }
      runtime.timer = setTimeout(tick, Math.max(0, target - performance.now()));
    };
    tick();
  } catch (error) {
    await runtime.session.stop();
    throw error;
  }
};

const readLoop = async (
  runtime: RadioRuntime,
  device: RadioSource
): Promise<void> => {
  // Keep transfers queued continuously, as in Fieldglass. Waiting for pairs
  // creates a refill barrier even when the first buffer is already available.
  type ReadResult = {data: ArrayBuffer} | {error: unknown};
  let sequence = 0;
  let outstanding = 0;
  let lastCompletion: number | undefined;
  const read = (): Promise<ReadResult> => {
    const gps = runtime.gpsDiagnostics;
    const submittedMs = gps ? stamp() : 0;
    const id = ++sequence;
    const depth = ++outstanding;
    return device.readSamples(65536).then(
      ({data}) => {
        outstanding--;
        if (gps) {
          const completedMs = stamp();
          runtime.timings.set(data, {
            sequence: id,
            submittedMs,
            completedMs,
            latencyMs: completedMs - submittedMs,
            requestedBytes: 65536 * iqStride(device.info.format),
            actualBytes: data.byteLength,
            interCompletionMs:
              lastCompletion === undefined
                ? undefined
                : completedMs - lastCompletion,
            outstandingAfterSubmit: depth,
            outstandingAtCompletion: outstanding,
            hidden: globalThis.document?.hidden ?? false
          });
          lastCompletion = completedMs;
        }
        return {data};
      },
      (error) => {
        outstanding--;
        gps?.note(
          `Read ${id} failed after ${(stamp() - submittedMs).toFixed(2)} ms: ${String(error)}`
        );
        return {error};
      }
    );
  };
  // At 2.4 MSPS one read lasts 27.3 ms. Keep the RTL endpoint supplied
  // through ~191 ms of callback jitter for GPS tracking and P25 voice.
  // These are pending USB requests, independent of the DSP backlog limit.
  const prime = () => {
    lastCompletion = undefined;
    const decoder = runtime.settings?.decoder;
    const depth =
      runtime.rtl && (decoder === "gps" || decoder === "p25") ? 8 : 2;
    return Array.from({length: depth}, read);
  };
  let pending = prime();
  try {
    while (runtime.running) {
      const result = await pending.shift()!;
      if (!runtime.running) {
        break;
      }
      if ("error" in result) {
        throw result.error;
      }
      // Drain old-frequency reads before hardware writes. Configuration
      // resets the decoder and endpoint, so these old buffers are discarded.
      if (runtime.commands.length) {
        runtime.gpsDiagnostics?.stop(
          "Retune: draining old-frequency reads",
          pending.length + 1 + runtime.queue.length
        );
        const drained = await Promise.all(pending);
        pending = [];
        for (const old of drained) {
          if ("error" in old) {
            throw old.error;
          }
        }
      }
      while (runtime.commands.length && runtime.running) {
        const command = runtime.commands.shift()!;
        try {
          const s = command.settings;
          validateSourceDecoder(s, device.info);
          await device.configure(s);
          validateSourceDecoder(s, device.info);
          runtime.session.onReceiver(device.info);
          configure(runtime, s, command.monitor, command.recenter);
          command.resolve();
        } catch (e) {
          command.reject(e instanceof Error ? e : Error(String(e)));
          throw e;
        }
      }
      if (!runtime.running) {
        break;
      }
      if (!pending.length) {
        pending = prime();
      } else {
        // Refill before dispatching IQ/DSP work. Results remain in request
        // order even if promise callbacks finish out of order.
        pending.push(read());
        runtime.enqueue(result.data);
      }
    }
  } catch (e) {
    await Promise.all(pending);
    pending = [];
    if (runtime.running) {
      runtime.fail(usbError(e));
    }
  } finally {
    // stop() waits for readLoop before closing the device.
    await Promise.all(pending);
  }
};
