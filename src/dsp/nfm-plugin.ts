import {ChannelBank, cicTaps} from "../gpu/bank";
import init, {NfmDecoder} from "../wasm/nfm";
import type {Settings} from "../model";
import type {DecoderEvent} from "../types";
import {
  matchesTone,
  type FrequencyPreset,
  type NfmMonitorConfig,
  type NfmChannelStatus
} from "../presets/model";
import type {DecoderPlugin} from "./plugins";
import {SameAudio} from "./same-audio";

export const nfmPlugin = async (
  settings: Settings,
  monitor: NfmMonitorConfig | null = null
): Promise<DecoderPlugin> => {
  await init();
  const presets: FrequencyPreset[] = monitor?.presets ?? [
    {
      id: "single",
      name: "NFM",
      frequency: settings.channel,
      decoder: "nfm",
      bandwidth: settings.bandwidth,
      deviation: settings.nfmDeviation,
      squelch: settings.squelch,
      tone: settings.tone,
      enabled: true
    }
  ];
  if (!presets.length || presets.length > 16) {
    throw Error("Monitor 1–16 NFM presets per capture window.");
  }
  for (const preset of presets) {
    if (
      preset.decoder !== "nfm" ||
      Math.abs(preset.frequency - settings.center) + preset.bandwidth / 2 >
        1200000 - 24000
    ) {
      throw Error("All virtual receivers must fit inside the 2.4 MHz capture.");
    }
  }
  const receivers = presets.map((preset) => ({
    preset,
    native: new NfmDecoder(
      preset.frequency - settings.center,
      preset.bandwidth,
      preset.deviation,
      preset.squelch ?? -120
    ),
    wasActive: false,
    fade: 0,
    same: new SameAudio(24000, `nfm:${preset.id}`, preset.frequency)
  }));
  let sameEnabled = false;
  let speechEnabled = false;
  let disposed = false;
  const setSameOptions = async (options: Settings["same"]) => {
    sameEnabled = options.enabled;
    await Promise.all(
      receivers.map(async (r) => {
        await r.same.configure(options);
        if (!disposed) {
          r.native.set_audio_tap_enabled(r.same.active || speechEnabled);
        }
      })
    );
  };
  await setSameOptions(settings.same);
  let selectedId: string | null = null;
  let holdId = monitor?.holdId ?? null;
  const bank =
    settings.acceleration !== "cpu" &&
    (receivers.length > 1 || settings.acceleration === "gpu")
      ? new ChannelBank(
          settings.acceleration,
          "NFM CIC",
          receivers.map((r) => r.native),
          presets.map((p) => p.frequency - settings.center),
          cicTaps(),
          25
        )
      : undefined;
  const process = (
    iq: Uint8Array,
    firstSample: number,
    filtered?: Float32Array[]
  ) => {
    const events: DecoderEvent[] = [];
    const channels: NfmChannelStatus[] = [];
    const audio = new Map<string, Float32Array>();
    for (const [index, receiver] of receivers.entries()) {
      const {preset, native} = receiver;
      const samples = filtered?.at(index) ?? native.process(iq);
      const tap =
        sameEnabled || speechEnabled ? native.take_audio_tap() : undefined;
      if (sameEnabled && tap) {
        events.push(...receiver.same.process(tap, firstSample / 2400000));
      }
      const measured = JSON.parse(native.status()) as Omit<
        NfmChannelStatus,
        "id" | "frequency"
      >;
      const status: NfmChannelStatus = {
        ...measured,
        id: preset.id,
        frequency: preset.frequency,
        open: measured.open && matchesTone(preset.tone, measured)
      };
      if (speechEnabled && tap?.length) {
        events.push({
          type: "speech-audio",
          samples: tap,
          sampleRate: 24000,
          channels: 1,
          startSeconds: firstSample / 2400000,
          streamId: preset.id,
          gate: status.open,
          receiver: {
            id: `nfm:${preset.id}`,
            label: preset.name,
            frequencyHz: preset.frequency,
            modulation: "NFM",
            source: "live",
            signalLevelDbfs: measured.level,
            bandwidthHz: preset.bandwidth
          }
        });
      }
      // A tone filter is optional. Detection never implies encryption/privacy.
      for (let frame = 0; frame < samples.length / 2; frame++) {
        receiver.fade += Math.max(
          -1 / 240,
          Math.min(1 / 240, Number(status.open) - receiver.fade)
        );
        samples[2 * frame]! *= receiver.fade;
        samples[2 * frame + 1]! *= receiver.fade;
      }
      channels.push(status);
      audio.set(preset.id, samples);
      if (status.carrier !== receiver.wasActive) {
        events.push({
          type: "activity",
          protocol: "nfm",
          event: {
            id: preset.id,
            frequency: preset.frequency,
            open: status.carrier,
            seconds: measured.seconds,
            level: measured.level,
            ctcss: measured.ctcss,
            dcs: measured.dcs
          }
        });
        receiver.wasActive = status.carrier;
      }
    }
    let next;
    if (holdId && channels.some((c) => c.id === holdId)) {
      next = holdId;
    } else if (!monitor) {
      next = "single";
    } else {
      next =
        channels.find((c) => c.id === selectedId && c.open)?.id ??
        channels.find((c) => c.open)?.id ??
        null;
    }
    if (next !== selectedId) {
      selectedId = next;
      events.push({type: "selection", protocol: "nfm", id: next});
    }
    if (selectedId) {
      events.push({
        type: "audio",
        samples: audio.get(selectedId)!,
        sampleRate: 48000,
        channels: 2,
        firstSample
      });
    }
    events.push({
      type: "telemetry",
      protocol: "nfm",
      status: {
        bankId: monitor?.bankId ?? null,
        windowKey: monitor?.windowKey ?? null,
        selectedId,
        channels,
        seconds: (firstSample + iq.length / 2) / 2400000
      }
    });
    return events;
  };
  return {
    setSameOptions,
    process,
    async processAsync(iq, first) {
      return process(iq, first, await bank?.run(iq));
    },
    setSpeechEnabled(enabled) {
      speechEnabled = enabled;
      for (const r of receivers) {
        r.native.set_audio_tap_enabled(r.same.active || enabled);
      }
    },
    finish: () => receivers.flatMap((r) => r.same.finish()),
    setHold(id) {
      holdId = id;
    },
    dispose() {
      bank?.dispose();
      disposed = true;
      for (const r of receivers) {
        r.same.dispose();
        r.native.free();
      }
    }
  };
};
