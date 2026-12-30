import {useEffect, useState, useRef} from "react";
import type {Settings} from "../model";
import {
  type MeteorOptions,
  type IqFormat,
  referenceSettings
} from "../meteor/model";

import type {ReplayOptions} from "../meteor/types";
import {DEFAULT_REPLAY, validateReplay} from "../meteor/replay";
import {inspectIq} from "../meteor/iq";
import {importMeteorProfile} from "../meteor/profile";
import {validateSettings} from "../meteor/settings";
import type {MeteorReplayRequest} from "./MeteorPanel";

export interface MeteorReplayState {
  setOptions: React.Dispatch<React.SetStateAction<ReplayOptions>>;
  file: File | null;
  startReplay: (estimateBias?: boolean) => Promise<void>;
  preparing: boolean;
  options: ReplayOptions;
  setFile: React.Dispatch<React.SetStateAction<File | null>>;
  metadataInput: React.RefObject<HTMLInputElement | null>;
  loadMetadata: (metadata: File | undefined) => Promise<void>;
  format: IqFormat;
  setFormat: React.Dispatch<React.SetStateAction<IqFormat>>;
  rate: number;
  setRate: React.Dispatch<React.SetStateAction<number>>;
  center: string;
  setCenter: React.Dispatch<React.SetStateAction<string>>;
  frequency: string;
  setFrequency: React.Dispatch<React.SetStateAction<string>>;
  setExpectedBytes: React.Dispatch<React.SetStateAction<number | undefined>>;
}

interface MeteorReplayOptions {
  settings: Settings;
  setDraft: React.Dispatch<React.SetStateAction<MeteorOptions>>;
  draft: MeteorOptions;
  setError: React.Dispatch<React.SetStateAction<string>>;
  onReplay: (request: MeteorReplayRequest) => Promise<void>;
}

export const useMeteorReplay = ({
  settings,
  setDraft,
  draft,
  setError,
  onReplay
}: MeteorReplayOptions): MeteorReplayState => {
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState<IqFormat>("cu8");
  const [rate, setRate] = useState(2400000);
  const [center, setCenter] = useState(String(settings.center / 1e6));
  const [frequency, setFrequency] = useState(String(settings.channel / 1e6));
  const [options, setOptions] = useState<ReplayOptions>({...DEFAULT_REPLAY});
  const [expectedBytes, setExpectedBytes] = useState<number>();
  const replayIntent = useRef(false);
  const metadataInput = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  useEffect(() => {
    setDraft(settings.meteor);
    setCenter(String(settings.center / 1e6));
    setFrequency(String(settings.channel / 1e6));
  }, [settings.meteor, settings.center, settings.channel]);
  const loadMetadata = async (metadata: File | undefined) => {
    if (!metadata) {
      return;
    }
    try {
      const profile = importMeteorProfile(JSON.parse(await metadata.text()), {
        ...settings,
        meteor: draft
      });
      setDraft(profile.settings.meteor);
      setCenter(String(profile.settings.center / 1e6));
      setFrequency(String(profile.settings.channel / 1e6));
      setOptions(profile.options);
      setRate(profile.sampleRate);
      setFormat(profile.format);
      setExpectedBytes(profile.expectedBytes);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const startReplay = async (estimateBias = false) => {
    if (!file || replayIntent.current) {
      return;
    }
    replayIntent.current = true;
    setPreparing(true);
    try {
      if (expectedBytes !== undefined && expectedBytes !== file.size) {
        throw Error(
          "IQ byte count does not match the imported capture metadata."
        );
      }
      const s: Settings = {
        ...settings,
        decoder: "meteor",
        center: Number(center) * 1e6,
        channel: Number(frequency) * 1e6,
        bandwidth: 180000,
        meteor: draft
      };
      if (file.name === "meteor_m2_72k.wav") {
        s.meteor = {
          ...draft,
          mode: "qpsk",
          nrzm: false,
          interleaved: false,
          symbolRate: 72000
        };
        s.center = s.channel;
      }
      const source = await inspectIq(file, {
        ...referenceSettings(s),
        sampleRate: rate,
        replayFormat: format
      });
      const r = referenceSettings(s, {
        sampleRate: source.sampleRate,
        format: source.format
      });
      const problem = validateSettings(r) || validateReplay(options, r);
      if (problem) {
        throw Error(problem);
      }
      // Choosing the manual action explicitly requests a one-shot replay,
      // independently of the continuous replay default.
      if (estimateBias) {
        setOptions((o) => ({...o, autoBias: false}));
      }
      setError("");
      await onReplay({
        file,
        source,
        settings: s,
        options: {
          ...options,
          ...(estimateBias ? {estimateBias: true, autoBias: false} : {})
        }
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      replayIntent.current = false;
      setPreparing(false);
    }
  };

  return {
    setOptions,
    file,
    startReplay,
    preparing,
    options,
    setFile,
    metadataInput,
    loadMetadata,
    format,
    setFormat,
    rate,
    setRate,
    center,
    setCenter,
    frequency,
    setFrequency,
    setExpectedBytes
  };
};
