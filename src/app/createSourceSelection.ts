import {compatibility} from "../decoders";
import {decoders, SAMPLE_RATE} from "../model";
import {sourceDefaults, type SourceOptions} from "../sources/model";
import {emptyMetrics} from "./metrics";
import type {ReceiverState} from "./useReceiverState";
import type {DecoderState} from "./useDecoderState";

export interface SourceSelection {
  chooseSource: (next: SourceOptions) => void;
  chooseCaptureRate: (sampleRate: number) => void;
}

export const createSourceSelection = (
  hardware: ReceiverState,
  signals: DecoderState
): SourceSelection => {
  const {
    active,
    busy,
    sourceOptions,
    setReceiverInfo,
    settings,
    setSettings,
    setRfDraft,
    setSourceOptions,
    setReplayView,
    setReplay,
    fft,
    receiver
  } = hardware;
  const {setMetrics} = signals;
  const chooseSource = (next: SourceOptions) => {
    if (active || busy) {
      return;
    }
    if (
      next.kind !== sourceOptions.kind ||
      next.url !== sourceOptions.url ||
      next.args !== sourceOptions.args ||
      next.iqFormat !== sourceOptions.iqFormat ||
      next.spyBandwidth !== sourceOptions.spyBandwidth
    ) {
      setReceiverInfo(null);
    }
    if (next.kind !== sourceOptions.kind) {
      setReceiverInfo(null);
      const caps = sourceDefaults(next.kind);
      const gain =
        settings.gain === null && caps.gain.auto
          ? null
          : Math.max(
              caps.gain.min,
              Math.min(caps.gain.max, settings.gain ?? 24)
            );
      const ppm = caps.ppm ? settings.ppm : 0;
      setSettings((s) => ({
        ...s,
        gain,
        ppm,
        sampleRate: SAMPLE_RATE,
        span: Math.min(s.span, SAMPLE_RATE)
      }));
      setRfDraft({gain: gain ?? 24, auto: gain === null, ppm: String(ppm)});
    }
    setSourceOptions(next);
    if (next.kind === "soapy") {
      setSettings((previous) => {
        const format = next.iqFormat ?? "cu8";
        const manifest = decoders.find((d) => d.id === previous.decoder)!;
        return !(manifest.requirements.inputFormats ?? ["cu8"]).includes(format)
          ? {...previous, decoder: "none", channel: previous.center}
          : previous;
      });
    }
  };
  const chooseCaptureRate = (sampleRate: number) => {
    if (active || busy) {
      return;
    }
    setReplayView(null);
    setReplay(null);
    fft.current = null;
    setMetrics(emptyMetrics);
    setSettings((s) => {
      const manifest = decoders.find((d) => d.id === s.decoder)!;
      const incompatible = compatibility(manifest, {
        ...receiver,
        sampleRate,
        availableSampleRate: Math.min(
          sampleRate,
          receiver.maxNativeRate ?? receiver.nativeRate
        )
      });
      return {
        ...s,
        sampleRate,
        span: sampleRate,
        decoder: incompatible ? "none" : s.decoder,
        channel:
          Math.abs(s.channel - s.center) > sampleRate / 2 ? s.center : s.channel
      };
    });
  };

  return {chooseSource, chooseCaptureRate};
};
