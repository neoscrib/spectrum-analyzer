import {
  type SourceOptions,
  readSourceOptions,
  sourceDefaults,
  type ReceiverInfo
} from "../sources/model";
import type {ScanReport} from "../dmr/discovery";
import {type ReplayState, RadioSession} from "../radio";
import {useEffect, useRef, useState} from "react";
import {BrowserAudio} from "../audio";
import type {Candidate} from "../find-frequency/model";
import {idleRecording, type RecordingState} from "../recording/model";
import {readSettings, type Settings} from "../model";

import {mhz} from "./frequency-format";

export interface ReceiverState {
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  sourceOptions: SourceOptions;
  setSourceOptions: React.Dispatch<React.SetStateAction<SourceOptions>>;
  receiverInfo: ReceiverInfo | null;
  setReceiverInfo: React.Dispatch<React.SetStateAction<ReceiverInfo | null>>;
  receiver: ReceiverInfo;
  replay: ReplayState | null;
  setReplay: React.Dispatch<React.SetStateAction<ReplayState | null>>;
  replayView: {settings: Settings; sampleRate: number} | null;
  setReplayView: React.Dispatch<
    React.SetStateAction<{settings: Settings; sampleRate: number} | null>
  >;
  recording: RecordingState;
  setRecording: React.Dispatch<React.SetStateAction<RecordingState>>;
  recordPreparing: boolean;
  setRecordPreparing: React.Dispatch<React.SetStateAction<boolean>>;
  recordIntent: React.RefObject<boolean>;
  temporaryTuning: React.RefObject<boolean>;
  settingsRef: React.RefObject<Settings>;
  centerInput: string;
  setCenterInput: React.Dispatch<React.SetStateAction<string>>;
  channelInput: string;
  setChannelInput: React.Dispatch<React.SetStateAction<string>>;
  rfDraft: {gain: number; auto: boolean; ppm: string};
  setRfDraft: React.Dispatch<
    React.SetStateAction<{gain: number; auto: boolean; ppm: string}>
  >;
  source: "idle" | "live" | "replay" | "test";
  setSource: React.Dispatch<
    React.SetStateAction<"idle" | "live" | "replay" | "test">
  >;
  receiverBusy: boolean;
  setBusy: React.Dispatch<React.SetStateAction<boolean>>;
  searchMode: "dmr" | "frequency" | null;
  setSearchMode: React.Dispatch<
    React.SetStateAction<"dmr" | "frequency" | null>
  >;
  surveySink: React.RefObject<((report: ScanReport) => void) | null>;
  findCandidates: Candidate[];
  setFindCandidates: React.Dispatch<React.SetStateAction<Candidate[]>>;
  findLock: React.RefObject<boolean>;
  busy: boolean;
  audioBusy: boolean;
  setAudioBusy: React.Dispatch<React.SetStateAction<boolean>>;
  playing: boolean;
  setPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  volume: number;
  setVolume: React.Dispatch<React.SetStateAction<number>>;
  error: string;
  setError: React.Dispatch<React.SetStateAction<string>>;
  testSpeed: number;
  setTestSpeed: React.Dispatch<React.SetStateAction<number>>;
  sourceRef: React.RefObject<"idle" | "live" | "replay" | "test">;
  speedRef: React.RefObject<number>;
  fft: React.RefObject<Float32Array<ArrayBufferLike> | null>;
  radio: RadioSession;
  audio: BrowserAudio;
  active: boolean;
  recordLocked: boolean;
  rfPending: boolean;
}

export const useReceiverState = (): ReceiverState => {
  const [settings, setSettings] = useState(readSettings);
  const [sourceOptions, setSourceOptions] = useState(readSourceOptions);
  const [receiverInfo, setReceiverInfo] = useState<ReceiverInfo | null>(null);
  const receiver =
    receiverInfo ?? sourceDefaults(sourceOptions.kind, sourceOptions.iqFormat);
  useEffect(() => {
    const {token: _token, ...saved} = sourceOptions;
    try {
      localStorage.setItem("spectrum-source", JSON.stringify(saved));
    } catch {
      // Source selection is session-only if the browser denies storage.
    }
  }, [sourceOptions]);
  const [replay, setReplay] = useState<ReplayState | null>(null);
  const [replayView, setReplayView] = useState<{
    settings: Settings;
    sampleRate: number;
  } | null>(null);
  const [recording, setRecording] = useState<RecordingState>(idleRecording);
  const [recordPreparing, setRecordPreparing] = useState(false);
  const recordIntent = useRef(false);
  const temporaryTuning = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [centerInput, setCenterInput] = useState(mhz(settings.center));
  const [channelInput, setChannelInput] = useState(mhz(settings.channel));
  const [rfDraft, setRfDraft] = useState({
    gain: settings.gain ?? 25.4,
    auto: settings.gain === null,
    ppm: String(settings.ppm)
  });
  const [source, setSource] = useState<"idle" | "live" | "test" | "replay">(
    "idle"
  );
  const [receiverBusy, setBusy] = useState(false);
  const [searchMode, setSearchMode] = useState<"frequency" | "dmr" | null>(
    null
  );
  const surveySink = useRef<((report: ScanReport) => void) | null>(null);
  const [findCandidates, setFindCandidates] = useState<Candidate[]>([]);
  const findLock = useRef(false);
  const busy = receiverBusy || !!searchMode;
  const [audioBusy, setAudioBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(50);
  const [error, setError] = useState("");
  const [testSpeed, setTestSpeed] = useState(16);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const speedRef = useRef(testSpeed);
  speedRef.current = testSpeed;
  const fft = useRef<Float32Array | null>(null);
  const [radio] = useState(() => {
    const session = new RadioSession();
    session.onReceiver = setReceiverInfo;
    return session;
  });
  const [audio] = useState(() => new BrowserAudio());
  const active = source !== "idle";
  const recordLocked =
    recordPreparing ||
    recording.phase === "recording" ||
    recording.phase === "saving";
  const rfPending =
    settings.gain !== (rfDraft.auto ? null : rfDraft.gain) ||
    settings.ppm !== Number(rfDraft.ppm);

  return {
    settings,
    setSettings,
    sourceOptions,
    setSourceOptions,
    receiverInfo,
    setReceiverInfo,
    receiver,
    replay,
    setReplay,
    replayView,
    setReplayView,
    recording,
    setRecording,
    recordPreparing,
    setRecordPreparing,
    recordIntent,
    temporaryTuning,
    settingsRef,
    centerInput,
    setCenterInput,
    channelInput,
    setChannelInput,
    rfDraft,
    setRfDraft,
    source,
    setSource,
    receiverBusy,
    setBusy,
    searchMode,
    setSearchMode,
    surveySink,
    findCandidates,
    setFindCandidates,
    findLock,
    busy,
    audioBusy,
    setAudioBusy,
    playing,
    setPlaying,
    volume,
    setVolume,
    error,
    setError,
    testSpeed,
    setTestSpeed,
    sourceRef,
    speedRef,
    fft,
    radio,
    audio,
    active,
    recordLocked,
    rfPending
  };
};
