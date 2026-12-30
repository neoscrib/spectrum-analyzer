import { AccelerationControl } from "./components/AccelerationControl";
import { report as reportAcceleration } from "./gpu/runtime";
import { defaultLiveDoppler } from "./meteor/live-doppler";
import { TranscriptionController } from "./transcription/controller";
const TranscriptionPanel = lazy(
  () => import("./components/TranscriptionPanel"),
);
import type { AdsbBatch } from "./adsb/model";
import { applyGpsOptions } from "./model";
import { gpsFrequency, type GpsBatch } from "./gps/model";
import { captureCenter, downlink, nextTune } from "./dmr/capacity";
import type { DmrBatch, DmrControls } from "./dmr/model";
import type { AcquireSurvey, ScanReport } from "./dmr/discovery";
import { AIS_CENTER, AIS_CHANNELS, type AisBatch } from "./ais/model";
import { GOES_HZ } from "./goes/model";
import { addBatch, type Archive } from "./goes/archive";
const GoesPanel = lazy(() => import("./components/GoesPanel"));
const DmrPanel = lazy(() => import("./components/DmrPanel"));
const OperatorNotes = lazy(() => import("./notes/OperatorNotes"));
const Library = lazy(() => import("./library/Library"));
import type { Asset, NoteTarget } from "./library/db";
import { useReplayFiles } from "./recording/ReplayFiles";
import { destination } from "./recording/destination";
import type { Schedule } from "./recording/schedules";
const AisPanel = lazy(() => import("./components/AisPanel"));
const GpsPanel = lazy(() => import("./components/GpsPanel"));
const AdsbPanel = lazy(() =>
  import("./components/AdsbPanel").then((m) => ({ default: m.AdsbPanel })),
);
import type { MeteorBiasCommand } from "./meteor/bias";
import { MeteorImageStore } from "./meteor/image-store";
import type { MeteorStatus, ChannelImage } from "./meteor/model";
import type { MeteorReplayRequest } from "./components/MeteorPanel";
import type { ReplayState } from "./radio";
import type { SameBatch } from "./same/model";
import type { IqReplayRequest } from "./recording/replay";
const SamePanel = lazy(() =>
  import("./components/SamePanel").then((m) => ({ default: m.SamePanel })),
);
const MeteorPanel = lazy(() =>
  import("./components/MeteorPanel").then((m) => ({ default: m.MeteorPanel })),
);
import {
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
  lazy,
  Suspense,
  type SetStateAction,
} from "react";
import {
  Activity,
  AudioLines,
  ChevronDown,
  CircleHelp,
  Cpu,
  FlaskConical,
  Headphones,
  NotebookPen,
  LibraryBig,
  Minus,
  Plus,
  Power,
  Radio,
  SlidersHorizontal,
  Square,
  Usb,
  Volume2,
  X,
} from "lucide-react";
import { BrowserAudio } from "./audio";
import { Spectrum } from "./components/Spectrum";
import { PlotRefresh } from "./components/PlotRefresh";
import { loadPlots, plotSettingsKey } from "./plot-settings";
import {
  CollapsibleSection,
  usePhoneLayout,
} from "./components/CollapsibleSection";
import { FindFrequency } from "./components/FindFrequency";
import type { Candidate } from "./find-frequency/model";
import type { SearchPort } from "./find-frequency/workflow";
import { MultiplexSpectrumView } from "./components/MultiplexSpectrum";
import { RdsPanel } from "./components/RdsPanel";
import type { RdsStatus } from "./rds/model";
import { WwvPanel } from "./components/WwvPanel";
import { P25Panel } from "./components/P25Panel";
import { PresetPanel } from "./components/PresetPanel";
import { RecordingPanel } from "./components/RecordingPanel";
import {
  type RecordingRequest,
  idleRecording,
  type RecordingState,
  type RecordingSink,
} from "./recording/model";
import { Rtl433Panel } from "./components/Rtl433Panel";
import type {
  Rtl433Message,
  Rtl433Status,
  Rtl433Protocol,
} from "./rtl433/model";
import { OokPanel } from "./components/OokPanel";
import type { OokCapture, OokStatus } from "./ook/model";
import { NfmPanel } from "./components/NfmPanel";
import { SquelchSelect, ToneSelect } from "./components/ToneSelect";
import {
  presetSettings,
  type NfmFeed,
  type NfmTelemetry,
  type NfmActivity,
  type NfmMonitorConfig,
} from "./presets/model";
import {
  type P25Config,
  type P25AudioIssue,
  type P25Feed,
  type P25Event,
  type P25Status,
} from "./p25/model";
import { P25SiteControls } from "./components/P25SiteControls";
import {
  controlMHz,
  PROFILE_KEY,
  loadProfiles,
  newSite,
  saveSite,
  siteFor,
  validControl,
  MAX_CONTROLS,
} from "./p25/profiles";
import { AutoCenterTiming, chooseP25Center } from "./p25/auto-center";
import { P25ControlSearch, controlProposal } from "./p25/control-search";
import { listens } from "./p25/model";
import { audibleTalkgroup, DEFAULT_P25_MIX } from "./p25/audio";
import { compatibility, wwvFrequencies } from "./decoders";
import type { WwvStatus, MultiplexSpectrum } from "./types";
import {
  AUDIO_RATE,
  decoders,
  defaults,
  FFT_SIZE,
  moveCenter,
  readSettings,
  SAMPLE_RATE,
  validateSettings,
  type Settings,
} from "./model";
import { RadioSession } from "./radio";
import { ReceiverSource } from "./components/ReceiverSource";
import { SpectrumReplay } from "./components/SpectrumReplay";
import {
  readSourceOptions,
  sourceDefaults,
  validateSourceDecoder,
  type ReceiverInfo,
  type SourceOptions,
} from "./sources/model";
import { selectDecoder } from "./decoder-settings";
import { AppAccess } from "./components/AppAccess";

const mhz = (hz: number) => (hz / 1e6).toFixed(4);
const spanLabel = (hz: number) =>
  hz >= 1e6 ? `${(hz / 1e6).toFixed(1)} MHz` : `${hz / 1000} kHz`;
type Metrics = {
  rms: number;
  clipping: number;
  cpu: number;
  backlog: number;
  samples: number;
  stereo: boolean;
};
const emptyMetrics: Metrics = {
  rms: -120,
  clipping: 0,
  cpu: 0,
  backlog: 0,
  samples: 0,
  stereo: false,
};

export default function App() {
  const phoneLayout = usePhoneLayout();
  const [receiverOpen, setReceiverOpen] = useState(true);
  const [spectrumOpen, setSpectrumOpen] = useState(true);
  const [settings, setSettings] = useState(readSettings);
  const [gps, setGps] = useState<GpsBatch | null>(null);
  const [goes, setGoes] = useState<Archive | null>(null);
  const [dmr, setDmr] = useState<DmrBatch | null>(null);
  const [ais, setAis] = useState<AisBatch | null>(null);
  const [sourceOptions, setSourceOptions] = useState(readSourceOptions);
  const [receiverInfo, setReceiverInfo] = useState<ReceiverInfo | null>(null);
  const receiver =
    receiverInfo ?? sourceDefaults(sourceOptions.kind, sourceOptions.iqFormat);
  useEffect(() => {
    const { token: _token, ...saved } = sourceOptions;
    localStorage.setItem("spectrum-source", JSON.stringify(saved));
  }, [sourceOptions]);
  const adsbQueue = useRef<AdsbBatch[]>([]);
  const [meteorStatus, setMeteorStatus] = useState<MeteorStatus | null>(null);
  const [meteorImages, setMeteorImages] = useState<ChannelImage[]>([]);
  const [meteorConstellation, setMeteorConstellation] =
    useState<Float32Array | null>(null);
  const meteorStore = useRef(new MeteorImageStore());
  const [meteorCapture, setMeteorCapture] = useState<string>();
  const [replay, setReplay] = useState<ReplayState | null>(null);
  const [replayView, setReplayView] = useState<{
    settings: Settings;
    sampleRate: number;
  } | null>(null);
  function resetMeteor() {
    setMeteorCapture(undefined);
    meteorStore.current.clear();
    setMeteorStatus(null);
    setMeteorImages([]);
    setMeteorConstellation(null);
  }
  const [recording, setRecording] = useState<RecordingState>(idleRecording);
  const [recordPreparing, setRecordPreparing] = useState(false);
  const recordIntent = useRef(false);
  const temporaryTuning = useRef(false);
  const [rtlStatus, setRtlStatus] = useState<Rtl433Status | null>(null);
  const [rtlProtocols, setRtlProtocols] = useState<Rtl433Protocol[]>([]);
  const [rtlMessages, setRtlMessages] = useState<Rtl433Message[]>([]);
  const rtlLatest = useRef<Rtl433Status | null>(null),
    rtlPending = useRef<Rtl433Message[]>([]),
    rtlId = useRef(0);
  const [rtlTest, setRtlTest] = useState(false);
  function flushRtl() {
    if (rtlLatest.current) setRtlStatus(rtlLatest.current);
    if (rtlPending.current.length) {
      const messages = rtlPending.current.splice(0);
      setRtlMessages((old) => [...old, ...messages].slice(-300));
    }
  }
  const [ookStatus, setOokStatus] = useState<OokStatus | null>(null);
  const [ookCaptures, setOokCaptures] = useState<OokCapture[]>([]);
  const ookLatest = useRef<OokStatus | null>(null),
    ookPending = useRef<OokCapture[]>([]),
    ookId = useRef(0);
  const [ookTest, setOokTest] = useState(false);
  const [profiles, setProfiles] = useState(() => loadProfiles(settings));
  const [profileSaveFailed, setProfileSaveFailed] = useState(false);
  const profileHz =
    settings.decoder === "p25"
      ? settings.channel
      : (profiles.lastControl ?? settings.channel);
  const p25Config = useMemo(
    () => siteFor(profiles.sites, profileHz) ?? newSite(profileHz),
    [profiles.sites, profileHz],
  );
  const primary = p25Config.controls[0];
  function setP25Config(change: SetStateAction<P25Config>) {
    setProfiles((previous) => {
      const current = siteFor(previous.sites, primary) ?? newSite(primary);
      const next = typeof change === "function" ? change(current) : change;
      return saveSite(previous, next);
    });
  }
  const [p25Feed, setP25Feed] = useState<P25Feed>({
    status: null,
    events: [],
  });
  const [p25Generation, setP25Generation] = useState(0);
  const [nfmFeed, setNfmFeed] = useState<NfmFeed>({ status: null, events: [] });
  const nfmStatus = useRef<NfmTelemetry | null>(null),
    nfmPending = useRef<NfmActivity[]>([]);
  const [appliedMonitor, setAppliedMonitor] = useState<NfmMonitorConfig | null>(
    null,
  );
  const [nfmTest, setNfmTest] = useState(false);
  const [p25Test, setP25Test] = useState(false);
  const p25Pending = useRef<P25Event[]>([]);
  const p25Timing = useRef<P25AudioIssue[]>([]);
  const p25Status = useRef<P25Status | null>(null);
  const p25ReceivedAt = useRef(0);
  const autoCenterTiming = useRef(new AutoCenterTiming());
  const controlSearch = useRef(new P25ControlSearch());
  const [controlSearchMessage, setControlSearchMessage] = useState("");
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [centerInput, setCenterInput] = useState(mhz(settings.center));
  const [channelInput, setChannelInput] = useState(mhz(settings.channel));
  const [rfDraft, setRfDraft] = useState({
    gain: settings.gain ?? 25.4,
    auto: settings.gain === null,
    ppm: String(settings.ppm),
  });
  const [source, setSource] = useState<"idle" | "live" | "test" | "replay">(
    "idle",
  );
  const [receiverBusy, setBusy] = useState(false);
  const [searchMode, setSearchMode] = useState<"frequency" | "dmr" | null>(null);
  const surveySink = useRef<((report: ScanReport) => void) | null>(null);
  const [findCandidates, setFindCandidates] = useState<Candidate[]>([]);
  const findLock = useRef(false);
  const busy = receiverBusy || !!searchMode;
  const [audioBusy, setAudioBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(50);
  const [p25Mix, setP25Mix] = useState(DEFAULT_P25_MIX);
  useEffect(() => setP25Mix(DEFAULT_P25_MIX), [primary]);
  const [error, setError] = useState("");
  const [help, setHelp] = useState(false);
  // Load the editor on first open. Keep a draft when the drawer closes.
  const [notesOpen, setNotesOpen] = useState<boolean | null>(null);
  const [noteTarget, setNoteTarget] = useState<NoteTarget>();
  const [libraryId, setLibraryId] = useState<string>();
  const replayFiles = useReplayFiles();
  function openNote(target: NoteTarget) {
    setLibraryId(undefined);
    setNoteTarget(target);
    setNotesOpen(true);
  }
  const [frozen, setFrozen] = useState(false);
  const [spectrumVisible, setSpectrumVisible] = useState(() => {
    try {
      return localStorage.getItem("spectrum-show-rf-plots") !== "false";
    } catch {
      return true;
    }
  });
  const spectrumDisplayed = spectrumVisible && (!phoneLayout || spectrumOpen);
  const spectrumVisibleRef = useRef(spectrumDisplayed);
  spectrumVisibleRef.current = spectrumDisplayed;
  const [peakHold, setPeakHold] = useState(false);
  const [plots, setPlots] = useState(loadPlots);
  const [floor, setFloor] = useState(-100);
  const [multiplexOpen, setMultiplexOpen] = useState(false);
  const multiplexEnabled = multiplexOpen && settings.decoder === "wfm";
  const multiplexVisible = useRef(multiplexEnabled);
  multiplexVisible.current = multiplexEnabled;
  const multiplex = useRef<MultiplexSpectrum | null>(null);
  const [rds, setRds] = useState<RdsStatus | null>(null);
  const sameQueue = useRef<SameBatch[]>([]);
  const [sameSession, setSameSession] = useState(0);
  const pendingRds = useRef<RdsStatus | null>(null);
  const [rdsTest, setRdsTest] = useState(false);
  const [metrics, setMetrics] = useState(emptyMetrics);
  const [wwv, setWwv] = useState<WwvStatus | null>(null);
  const [wwvOrigin, setWwvOrigin] = useState<"live" | "test" | null>(null);
  const lastWwv = useRef<WwvStatus | null>(null);
  const [testSpeed, setTestSpeed] = useState(16);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const speedRef = useRef(testSpeed);
  speedRef.current = testSpeed;
  const fft = useRef<Float32Array | null>(null);
  const radio = useRef<RadioSession | null>(null);
  const audio = useRef<BrowserAudio | null>(null);
  if (!radio.current) radio.current = new RadioSession();
  radio.current.onReceiver = setReceiverInfo;
  if (!audio.current) audio.current = new BrowserAudio();
  const dmrControls = useRef<DmrControls | undefined>(undefined);
  const setDmrControls = useCallback(
    (controls: DmrControls) => {
      dmrControls.current = controls;
      audio.current?.setDmrControls(controls);
    },
    [],
  );
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const transcription = useRef<TranscriptionController | null>(null);
  if (!transcription.current)
    transcription.current = new TranscriptionController({
      acceleration: () => settingsRef.current.acceleration,
    });
  const speechAliases = useRef(p25Config);
  speechAliases.current = p25Config;
  useEffect(() => {
    const controller = transcription.current!,
      session = radio.current!;
    session.onSpeech = (packet) => {
      const tg = packet.receiver.talkgroup;
      const alias = tg
        ? speechAliases.current.rules.find(
            (r) => tg >= r.id && tg <= (r.max ?? r.id),
          )?.name
        : undefined;
      if (alias) packet.receiver.label = alias;
      controller.pushAudio(packet);
    };
    session.onSpeechEnd = controller.endInput;
    const unsubscribe = controller.subscribe(() => {
      const state = controller.getSnapshot();
      setSpeechEnabled(state.enabled);
      session.setSpeechEnabled(state.enabled && state.phase === "ready");
    });
    void controller.restoreHistory();
    return () => {
      unsubscribe();
      session.setSpeechEnabled(false);
      void controller.dispose();
    };
  }, []);
  const active = source !== "idle";
  function lockForSearch(mode: "frequency" | "dmr") {
    if (
      sourceRef.current !== "live" ||
      receiverBusy ||
      findLock.current ||
      recordLocked ||
      recordIntent.current
    )
      throw Error(
        "Finish the current receiver operation or recording before searching.",
      );
    const previous = structuredClone(settingsRef.current);
    findLock.current = true;
    setSearchMode(mode);
    setError("");
    audio.current!.clear();
    return previous;
  }
  function unlockSearch(previous: Settings) {
    settingsRef.current = previous;
    setSettings(previous);
    fft.current = null;
    findLock.current = false;
    setSearchMode(null);
  }
  const acquireSurvey: AcquireSurvey = (report) => {
    const previous = lockForSearch("dmr");
    setDmr(null);
    surveySink.current = report;
    return {
      tune: async ({ center, frequencies }) => {
        const tuned = { ...previous, center, channel: frequencies[0] };
        await radio.current!.update({ ...tuned, dmrScan: frequencies });
        fft.current = null;
        setSettings(tuned);
      },
      restore: async () => {
        surveySink.current = null;
        try {
          if (sourceRef.current === "live")
            await radio.current!.update(previous);
        } finally {
          audio.current!.clear();
          unlockSearch(previous);
        }
      },
    };
  };
  function acquireFrequencySearch(gain: number): SearchPort {
    const previous = lockForSearch("frequency");
    const monitor = appliedMonitor;
    const draft = { ...rfDraft };
    setFrozen(false);
    setSpectrumVisible(true);
    setSpectrumOpen(true);
    audio.current!.pause();
    setPlaying(false);
    setAppliedMonitor(null);
    return {
      measure: async (s, rate, seconds, signal, settled, reaction) =>
        radio.current!.measureFrequency(
          { ...s, gain },
          rate,
          seconds,
          signal,
          () => {
            setSettings({ ...s, gain });
            setRfDraft({ gain, auto: false, ppm: String(s.ppm) });
            fft.current = null;
            settled();
          },
          reaction,
        ),
      restore: async () => {
        try {
          if (sourceRef.current !== "live")
            throw Error("Receiver disconnected.");
          await radio.current!.update(previous, monitor);
          setAppliedMonitor(monitor);
        } finally {
          // Preserve the saved configuration even when the USB device vanished.
          unlockSearch(previous);
          setRfDraft(draft);
        }
      },
    };
  }
  function chooseSource(next: SourceOptions) {
    if (active || busy) return;
    if (
      next.kind !== sourceOptions.kind ||
      next.url !== sourceOptions.url ||
      next.args !== sourceOptions.args ||
      next.iqFormat !== sourceOptions.iqFormat ||
      next.spyBandwidth !== sourceOptions.spyBandwidth
    )
      setReceiverInfo(null);
    if (next.kind !== sourceOptions.kind) {
      setReceiverInfo(null);
      const caps = sourceDefaults(next.kind);
      const gain =
        settings.gain === null && caps.gain.auto
          ? null
          : Math.max(
              caps.gain.min,
              Math.min(caps.gain.max, settings.gain ?? 24),
            );
      const ppm = caps.ppm ? settings.ppm : 0;
      setSettings((s) => ({
        ...s,
        gain,
        ppm,
        sampleRate: SAMPLE_RATE,
        span: Math.min(s.span, SAMPLE_RATE),
      }));
      setRfDraft({ gain: gain ?? 24, auto: gain === null, ppm: String(ppm) });
    }
    setSourceOptions(next);
    if (next.kind === "soapy") {
      setSettings((previous) => {
        const format = next.iqFormat ?? "cu8";
        const manifest = decoders.find((d) => d.id === previous.decoder)!;
        return !(manifest.requirements.inputFormats ?? ["cu8"]).includes(format)
          ? { ...previous, decoder: "none", channel: previous.center }
          : previous;
      });
    }
  }
  function chooseCaptureRate(sampleRate: number) {
    if (active || busy) return;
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
          receiver.maxNativeRate ?? receiver.nativeRate,
        ),
      });
      return {
        ...s,
        sampleRate,
        span: sampleRate,
        decoder: incompatible ? "none" : s.decoder,
        channel:
          Math.abs(s.channel - s.center) > sampleRate / 2
            ? s.center
            : s.channel,
      };
    });
  }
  const recordLocked =
    recordPreparing ||
    recording.phase === "recording" ||
    recording.phase === "saving";
  const rfPending =
    settings.gain !== (rfDraft.auto ? null : rfDraft.gain) ||
    settings.ppm !== Number(rfDraft.ppm);
  useEffect(() => {
    let last = 0,
      samples = 0;
    const session = radio.current!,
      player = audio.current!;
    session.onRecording = (state) => {
      setRecording(state);
      if (
        state.phase === "complete" &&
        state.mode === "library" &&
        state.info?.settings.decoder === "meteor"
      )
        setMeteorCapture(state.info.filename);
    };
    player.onP25Timing = (issue) => {
      p25Timing.current = [issue, ...p25Timing.current.slice(0, 19)];
    };
    session.onReplay = (state) => {
      setReplay(state);
      if (state.phase === "complete") {
        player.finish();
        setSource("idle");
        setPlaying(false);
      }
    };
    session.onFrame = (frame, backlog) => {
      frame.acceleration?.forEach(reportAcceleration);
      if (frame.spectrum && spectrumVisibleRef.current)
        fft.current = frame.spectrum;
      let stereo = false;
      for (const event of frame.events) {
        if (event.type === "telemetry" && event.protocol === "adsb") {
          adsbQueue.current.push(event.batch);
          if (adsbQueue.current.length > 8) adsbQueue.current.shift();
        }
        if (event.type === "same") sameQueue.current.push(event.batch);
        if (event.type === "reset" && event.protocol === "meteor")
          resetMeteor();
        if (event.type === "telemetry" && event.protocol === "meteor") {
          setMeteorStatus(event.status);
          setMeteorConstellation(event.constellation);
        }
        if (event.type === "image" && event.protocol === "meteor") {
          meteorStore.current.merge(event.image);
          setMeteorImages(meteorStore.current.images());
        }
        if (event.type === "spectrum" && multiplexVisible.current)
          multiplex.current = event.multiplex;
        if (event.type === "selection" && event.protocol === "nfm")
          player.clear();
        if (
          event.type === "audio" &&
          !(
            sourceRef.current === "test" &&
            settingsRef.current.decoder === "wwv" &&
            speedRef.current > 1
          )
        )
          player.push(event.samples, event.dmr ?? event.p25);
        if (event.type === "telemetry" && event.protocol === "wfm") {
          stereo = event.stereo;
          if (event.rds) pendingRds.current = event.rds;
        }
        if (event.type === "telemetry" && event.protocol === "rtl433") {
          rtlLatest.current = event.status;
          if (event.status.protocols) setRtlProtocols(event.status.protocols);
        }
        if (event.type === "telemetry" && event.protocol === "goes")
          setGoes((old) => addBatch(old, event.batch));
        if (event.type === "telemetry" && event.protocol === "dmr") {
          if (event.batch.discovery) surveySink.current?.(event.batch.discovery);
          else if (!surveySink.current) setDmr(event.batch);
        }
        if (event.type === "telemetry" && event.protocol === "ais")
          setAis(event.batch);
        if (event.type === "telemetry" && event.protocol === "gps")
          setGps(event.batch);
        if (event.type === "message" && event.protocol === "rtl433") {
          rtlPending.current.push({
            id: ++rtlId.current,
            receivedAt: new Date().toISOString(),
            source: sourceRef.current === "test" ? "test" : "live",
            frequency: settingsRef.current.channel,
            bandwidth: settingsRef.current.bandwidth,
            data: event.data,
            raw: event.raw,
          });
          if (rtlPending.current.length > 300) rtlPending.current.shift();
        }
        if (event.type === "telemetry" && event.protocol === "ook")
          ookLatest.current = event.status;
        if (event.type === "message" && event.protocol === "ook") {
          ookPending.current.push({
            ...event.burst,
            id: ++ookId.current,
            frequency: settingsRef.current.channel,
            bandwidth: settingsRef.current.bandwidth,
            options: { ...settingsRef.current.ook },
            test: sourceRef.current === "test",
            receivedAt: new Date().toISOString(),
          });
          if (ookPending.current.length > 100) ookPending.current.shift();
        }
        if (event.type === "timecode") lastWwv.current = event.status;
        if (event.type === "message" && event.protocol === "p25")
          p25Pending.current.push(event.event);
        if (event.type === "telemetry" && event.protocol === "p25") {
          p25Status.current = event.status;
          p25ReceivedAt.current = performance.now();
        }
        if (event.type === "telemetry" && event.protocol === "nfm")
          nfmStatus.current = event.status;
        if (event.type === "activity" && event.protocol === "nfm")
          nfmPending.current.push(event.event);
      }
      samples += frame.samples;
      if (performance.now() - last > 180) {
        setMetrics({
          rms: frame.rms,
          clipping: frame.clipping,
          cpu: frame.samples
            ? (frame.elapsed /
                ((frame.samples / (frame.sampleRate ?? SAMPLE_RATE)) * 1000)) *
              100
            : 0,
          backlog,
          samples,
          stereo,
        });
        flushRtl();
        // Batch RDS with monitor telemetry instead of repainting the whole
        // app again between monitor updates, especially on slower phones.
        if (pendingRds.current) {
          setRds(pendingRds.current);
          pendingRds.current = null;
        }
        if (lastWwv.current) setWwv(lastWwv.current);
        if (ookLatest.current) setOokStatus(ookLatest.current);
        if (ookPending.current.length) {
          const captures = ookPending.current.splice(0);
          setOokCaptures((old) => [...old, ...captures].slice(-100));
        }
        if (p25Status.current)
          setP25Feed({
            status: p25Status.current,
            events: p25Pending.current.splice(0),
            timing: p25Timing.current,
          });
        if (nfmStatus.current)
          setNfmFeed({
            status: nfmStatus.current,
            events: nfmPending.current.splice(0),
          });
        last = performance.now();
      }
    };
    session.onError = (message) => {
      player.pause();
      setPlaying(false);
      setError(message);
      void session.stop().finally(() => {
        setSource("idle");
        setAppliedMonitor(null);
        setBusy(false);
      });
    };
    return () => {
      void session.stop();
      void player.close();
    };
  }, []);
  useEffect(() => {
    radio.current!.setPlotSettings(plots);
    try {
      localStorage.setItem(plotSettingsKey, JSON.stringify(plots));
    } catch {
      /* Keep live controls available without browser storage. */
    }
  }, [plots]);
  useEffect(() => {
    multiplex.current = null;
    radio.current!.setWfmMultiplex(multiplexEnabled);
  }, [multiplexEnabled]);
  useEffect(() => {
    fft.current = null;
    radio.current!.setSpectrumEnabled(spectrumDisplayed);
    try {
      localStorage.setItem("spectrum-show-rf-plots", String(spectrumVisible));
    } catch {
      /* Display preferences are optional when storage is unavailable. */
    }
  }, [spectrumVisible, spectrumDisplayed]);
  useEffect(() => {
    if (findLock.current || temporaryTuning.current) return;
    try {
      localStorage.setItem("spectrum-settings", JSON.stringify(settings));
    } catch {
      /* Storage may be disabled. */
    }
  }, [settings]);
  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles));
      setProfileSaveFailed(false);
    } catch {
      setProfileSaveFailed(true);
    }
  }, [profiles]);
  // Alias text edits do not reset control synchronization or flush audio.
  const p25ListenKey = JSON.stringify([
    p25Config.defaultListen,
    p25Config.maxVoices,
    p25Config.rules.map((r) => [r.id, r.max, r.listen]),
  ]);
  useEffect(() => {
    radio.current!.setP25Policy(p25Config);
    audio.current!.setP25Policy(p25Config);
  }, [p25ListenKey]);
  useEffect(() => {
    audio.current!.setP25Mix(p25Mix);
  }, [p25Mix]);
  const dmrPlan = settings.dmr.capacity;
  const lastDmrHop = useRef<DmrBatch | null>(null);
  useEffect(() => {
    if (
      !dmr || dmr === lastDmrHop.current || !dmrPlan?.enabled ||
      settings.decoder !== "dmr" || source !== "live" || busy ||
      recordLocked || recordIntent.current || findLock.current ||
      dmr.frequency !== settings.channel || dmr.capacity?.center !== settings.center
    ) return;
    const hop = nextTune(dmrPlan, dmr, dmrControls.current);
    if (!hop) return;
    const rest = dmr.capacity.rest;
    const center = captureCenter(
      dmrPlan, hop.hz, rest && downlink(dmrPlan, rest), receiver,
    );
    if (center === undefined) return;
    lastDmrHop.current = dmr;
    setBusy(true);
    void radio.current!.recenterDmr(center, hop.hz)
      .then(() => {
        audio.current!.clear();
        fft.current = null;
        setSettings((previous) => ({ ...previous, center, channel: hop.hz }));
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  }, [dmr, dmrPlan, settings.decoder, settings.center, settings.channel, source, busy, recordLocked, receiver]);
  useEffect(() => {
    const now = performance.now(),
      status = p25Feed.status;
    if (
      !active ||
      busy ||
      recordLocked ||
      recordIntent.current ||
      settings.decoder !== "p25" ||
      p25Config.autoCenter === false ||
      !status?.controlLocked ||
      now - p25ReceivedAt.current > 1200
    ) {
      autoCenterTiming.current.observe(null, now);
      return;
    }
    const protectedCalls = playing
      ? (status.calls ?? []).filter(
          (c) =>
            c.selected &&
            c.encrypted === false &&
            status.audioStreams?.some((s) => s.id === c.streamId) &&
            listens(c.talkgroup, p25Config) &&
            audibleTalkgroup(c.talkgroup, p25Mix),
        )
      : [];
    // A center change resets every RF demodulator. Wait for audible calls to
    // finish rather than repeatedly interrupting a busy site to chase grants.
    if (protectedCalls.length) {
      autoCenterTiming.current.observe(null, now);
      return;
    }
    const proposal = chooseP25Center(
      settings.center,
      settings.channel,
      status.calls ?? [],
      p25Config,
      protectedCalls.map((c) => c.frequency),
    );
    const center = autoCenterTiming.current.observe(proposal, now);
    if (center === null) return;
    setBusy(true);
    void radio
      .current!.recenterP25(center)
      .then(() => {
        audio.current!.clear();
        fft.current = null;
        setSettings((previous) => ({ ...previous, center }));
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  }, [
    p25Feed.status,
    active,
    busy,
    recordLocked,
    settings.decoder,
    p25Config.autoCenter,
    settings.center,
    settings.channel,
    p25ListenKey,
    playing,
    p25Mix,
  ]);
  useEffect(() => {
    setCenterInput(mhz(settings.center));
    setChannelInput(
      settings.decoder === "p25"
        ? controlMHz(settings.channel)
        : mhz(settings.channel),
    );
  }, [settings.center, settings.channel, settings.decoder]);

  useEffect(() => {
    const now = performance.now();
    const status = p25Feed.status;
    const enabled = p25Config.autoControl === true;
    const proposal = controlSearch.current.observe({
      now,
      enabled,
      active:
        active &&
        settings.decoder === "p25" &&
        (source === "live" || source === "test"),
      paused: busy || recordLocked || recordIntent.current || findLock.current,
      fresh: !!status && now - p25ReceivedAt.current < 1200,
      locked: status?.controlLocked === true,
      settings,
      receiver,
      information: status?.information,
      saved: p25Config.controls,
      allowed: (hz) => {
        const owner = siteFor(profiles.sites, hz);
        return owner
          ? owner.controls[0] === primary
          : p25Config.controls.length < MAX_CONTROLS;
      },
    });
    if (!enabled || !active || settings.decoder !== "p25") {
      setControlSearchMessage("");
      return;
    }
    if (status?.controlLocked && now - p25ReceivedAt.current < 1200)
      setControlSearchMessage(
        `Control locked on ${controlMHz(settings.channel)} MHz`,
      );
    else if (!proposal && !busy && !recordLocked)
      setControlSearchMessage(
        "Waiting for valid control data · checking learned and saved controls after the 5-second grace period",
      );
    if (!proposal) return;
    setControlSearchMessage(
      `Control lock lost · trying ${controlMHz(proposal.channel)} MHz`,
    );
    void apply({ ...settings, ...proposal }, null, true);
  }, [
    p25Feed.status,
    p25Config.autoControl,
    p25Config.controls,
    active,
    source,
    busy,
    recordLocked,
    settings,
    receiver,
  ]);

  function tuneP25(channel: number, site?: P25Config) {
    return apply({ ...settings, channel }, null, false, site);
  }
  async function apply(
    next: Settings,
    monitor: NfmMonitorConfig | null = null,
    automaticControl = false,
    importedSite?: P25Config,
    temporary = false,
  ): Promise<boolean> {
    if (receiverBusy || findLock.current) return false;
    if (!automaticControl) {
      controlSearch.current.reset();
      setControlSearchMessage("");
    }
    try {
      if (source === "replay")
        throw Error(
          "Stop replay before changing receiver or decoder settings.",
        );
      if (next.decoder === "p25") {
        const channel = Math.round(next.channel);
        if (!validControl(channel))
          throw Error("Enter a P25 control frequency from 24 to 1766 MHz.");
        next = { ...next, channel };
        if (
          !temporary &&
          !automaticControl &&
          (channel !== settings.channel || settings.decoder !== "p25")
        ) {
          const proposal = controlProposal(
            {
              ...next,
              channel:
                settings.decoder === "p25" ? settings.channel : next.center,
            },
            channel,
            receiver,
          );
          if (proposal) next = { ...next, ...proposal };
          else if (source !== "live")
            next.center = Math.max(24e6, channel - 675000);
        }
      }
      if (!temporary && next.decoder === "meteor")
        next = { ...next, meteor: defaultLiveDoppler(next.meteor) };
      validateSettings(next);
      if (source === "live") validateSourceDecoder(next, receiver);
      setReplayView(null);
      resetMeteor();
      if (active && settingsRef.current.decoder === "p25")
        autoCenterTiming.current.defer(performance.now());
      setError("");
      setBusy(true);
      if (active) await radio.current!.update(next, monitor);
      audio.current!.clear();
      setMetrics((m) => ({ ...m, stereo: false }));
      multiplex.current = null;
      pendingRds.current = null;
      setRds(null);
      setWwv(null);
      setGps(null);
      setGoes(null);
      setDmr(null);
      lastWwv.current = null;
      setWwvOrigin(active ? source : null);
      p25Pending.current = [];
      p25Timing.current = [];
      p25Status.current = null;
      setP25Feed({ status: null, events: [] });
      setP25Generation((n) => n + 1);
      setP25Test(source === "test");
      nfmPending.current = [];
      nfmStatus.current = null;
      setNfmFeed({ status: null, events: [] });
      setAppliedMonitor(monitor);
      setNfmTest(source === "test");
      rtlLatest.current = null;
      rtlPending.current = [];
      setRtlStatus(null);
      setRtlTest(source === "test");
      ookLatest.current = null;
      ookPending.current = [];
      setOokStatus(null);
      setOokTest(source === "test");
      radio.current!.setTestSpeed(next.decoder === "wwv" ? testSpeed : 1);
      if (
        !temporary &&
        (!decoders
          .find((d) => d.id === next.decoder)
          ?.outputs.includes("audio") ||
          (source === "test" && next.decoder === "wwv" && testSpeed > 1))
      ) {
        audio.current!.pause();
        setPlaying(false);
      }
      if (next.center !== settingsRef.current.center) fft.current = null;
      if (!temporary && next.decoder === "p25") {
        const { channel } = next;
        // Failover uses the current site's broadcast alternates. A manual
        // retune to an unfamiliar control starts with an empty profile.
        const target =
          importedSite ??
          siteFor(profiles.sites, channel) ??
          (automaticControl
            ? { ...p25Config, controls: [...p25Config.controls, channel] }
            : newSite(channel));
        setProfiles((previous) => ({
          ...(importedSite || automaticControl
            ? saveSite(previous, target)
            : previous),
          lastControl: channel,
        }));
        next = { ...next, p25AutoCenter: target.autoCenter !== false };
      }
      setSettings(next);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function start(
    kind: "live" | "test",
    override?: Settings,
    monitor: NfmMonitorConfig | null = null,
  ): Promise<boolean> {
    if (busy) return false;
    setError("");
    setBusy(true);
    setFrozen(false);
    resetMeteor();
    setReplayView(null);
    autoCenterTiming.current.reset();
    controlSearch.current.reset();
    setControlSearchMessage("");
    fft.current = null;
    setMetrics(emptyMetrics);
    setWwv(null);
    setGps(null);
    setGoes(null);
    setDmr(null);
    setAis(null);
    lastWwv.current = null;
    setWwvOrigin(kind);
    pendingRds.current = null;
    setRds(null);
    setRdsTest(kind === "test");
    adsbQueue.current = [];
    setSameSession((s) => s + 1);
    multiplex.current = null;
    p25Pending.current = [];
    p25Timing.current = [];
    p25Status.current = null;
    setP25Feed({ status: null, events: [] });
    setP25Generation((n) => n + 1);
    setP25Test(kind === "test");
    nfmPending.current = [];
    nfmStatus.current = null;
    setNfmFeed({ status: null, events: [] });
    setNfmTest(kind === "test");
    rtlLatest.current = null;
    rtlPending.current = [];
    setRtlStatus(null);
    setRtlTest(kind === "test");
    ookLatest.current = null;
    ookPending.current = [];
    setOokStatus(null);
    setOokTest(kind === "test");
    // A known source starts with known tuning; receiver settings remain otherwise intact.
    let current =
      override ??
      (kind === "live"
        ? {
            ...settingsRef.current,
            gain: rfDraft.auto ? null : rfDraft.gain,
            ppm: Number(rfDraft.ppm),
          }
        : settingsRef.current);
    if (current.decoder === "meteor")
      current = { ...current, meteor: defaultLiveDoppler(current.meteor) };
    const testProfile =
      current.decoder === "dmr"
        ? {
            center: 438400000,
            channel: 438500000,
            span: SAMPLE_RATE,
            decoder: "dmr" as const,
          }
        : current.decoder === "ais"
        ? {
            center: AIS_CENTER,
            channel:
              current.ais.channels === "both"
                ? AIS_CENTER
                : AIS_CHANNELS[current.ais.channels],
            span: SAMPLE_RATE,
            decoder: "ais" as const,
          }
        : current.decoder === "gps"
          ? {
              center: gpsFrequency(current.gps),
              channel: gpsFrequency(current.gps),
              span: SAMPLE_RATE,
              decoder: "gps" as const,
            }
          : current.decoder === "adsb"
            ? {
                center: 1090000000,
                channel: 1090000000,
                span: SAMPLE_RATE,
                decoder: "adsb" as const,
              }
            : current.decoder === "meteor"
              ? {
                  center: 137750000,
                  channel: 137900000,
                  span: 600000,
                  decoder: "meteor" as const,
                }
              : current.decoder === "rtl433"
                ? {
                    center: 433750000,
                    channel: 433920000,
                    span: 600000,
                    decoder: "rtl433" as const,
                  }
                : current.decoder === "ook"
                  ? {
                      center: 433750000,
                      channel: 433920000,
                      span: 600000,
                      decoder: "ook" as const,
                    }
                  : current.decoder === "nfm"
                    ? {
                        center: 462400000,
                        channel: 462562500,
                        span: 600000,
                        decoder: "nfm" as const,
                      }
                    : current.decoder === "p25"
                      ? {
                          center: 852400000,
                          channel: 853075000,
                          span: SAMPLE_RATE,
                          decoder: "p25" as const,
                        }
                      : current.decoder === "wwv"
                        ? {
                            center: 25050000,
                            channel: 25000000,
                            span: 150000,
                            decoder: "wwv" as const,
                          }
                        : current.decoder === "goes"
                          ? {
                              center: GOES_HZ,
                              channel: GOES_HZ,
                              span: SAMPLE_RATE,
                              decoder: "goes" as const,
                            }
                          : current.decoder === "am"
                            ? {
                                center: 120000000,
                                channel: 120100000,
                                span: 300000,
                                decoder: "am" as const,
                              }
                            : {
                                center: defaults.center,
                                channel: defaults.channel,
                                span: current.span,
                                decoder: "wfm" as const,
                              };
    const testManifest = decoders.find((d) => d.id === testProfile.decoder)!;
    const s =
      kind === "test" && !override
        ? {
            ...current,
            ...testProfile,
            bandwidth: testManifest.bandwidths.includes(current.bandwidth)
              ? current.bandwidth
              : testManifest.requirements.bandwidthHz,
          }
        : current;
    try {
      // connect() invokes the USB chooser before its first await.
      const starting =
        kind === "live"
          ? radio.current!.connect(s, monitor, sourceOptions)
          : (radio.current!.setTestSpeed(s.decoder === "wwv" ? testSpeed : 1),
            radio.current!.test(s, monitor));
      const connected = await starting;
      const applied = connected ?? s;
      setSettings(applied);
      if (kind === "live")
        setRfDraft({
          gain: applied.gain ?? receiver.gain.min,
          auto: applied.gain === null,
          ppm: String(applied.ppm),
        });
      setSource(kind);
      setAppliedMonitor(monitor);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  function meteorBiasControl(command: MeteorBiasCommand) {
    if (source !== "replay") {
      if (command.action === "apply")
        setSettings((s) => ({
          ...s,
          meteor: { ...s.meteor, frequencyBiasHz: command.biasHz },
        }));
      if (command.action === "auto")
        setSettings((s) => ({
          ...s,
          meteor: { ...s.meteor, autoBias: command.enabled },
        }));
    }
    radio.current!.setMeteorBias(command);
  }
  async function startMeteorReplay(
    request: MeteorReplayRequest,
    fromLibrary = false,
  ) {
    if (busy || active) return;
    setBusy(true);
    setError("");
    resetMeteor();
    setReplay(null);
    fft.current = null;
    setMetrics(emptyMetrics);
    audio.current!.pause();
    audio.current!.clear();
    setPlaying(false);
    setFrozen(false);
    try {
      await radio.current!.replay(
        request.file,
        request.source,
        request.settings,
        request.options,
      );
      if (fromLibrary) setSettings(request.settings);
      setReplayView({
        settings: request.settings,
        sampleRate: request.source.sampleRate,
      });
      setSource("replay");
    } catch (e) {
      if (fromLibrary) throw e;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function startIqReplay(request: IqReplayRequest, fromLibrary = false) {
    if (busy || active) return;
    setBusy(true);
    setError("");
    audio.current!.pause();
    setPlaying(false);
    setMetrics(emptyMetrics);
    fft.current = null;
    pendingRds.current = null;
    setRds(null);
    setGps(null);
    setGoes(null);
    setDmr(null);
    setAis(null);
    adsbQueue.current = [];
    setSameSession((s) => s + 1);
    setReplay(null);
    try {
      validateSettings(request.settings);
      await radio.current!.replay(
        request.file,
        request.source,
        request.settings,
        {
          startSeconds: 0,
          durationSeconds: null,
          frequencyOffsetHz: 0,
          autoBias: false,
          fast: request.fast ?? false,
        },
      );
      // GOES and GPS replay can use a different sample rate and RF center from the receiver.
      // Keep the live settings intact and apply file tuning only to the replay view.
      if (fromLibrary || !["goes", "gps"].includes(request.settings.decoder))
        setSettings(request.settings);
      setReplayView({
        settings: request.settings,
        sampleRate: request.source.sampleRate,
      });
      setSource("replay");
      setFrozen(false);
    } catch (error) {
      if (fromLibrary) throw error;
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  async function stop() {
    setBusy(true);
    audio.current!.pause();
    setPlaying(false);
    await radio.current!.stop();
    flushRtl();
    if (ookLatest.current) setOokStatus(ookLatest.current);
    if (ookPending.current.length) {
      const captures = ookPending.current.splice(0);
      setOokCaptures((old) => [...old, ...captures].slice(-100));
    }
    setSource("idle");
    setAppliedMonitor(null);
    setBusy(false);
  }
  async function replayAsset(item: Asset, spectrum: boolean) {
    if (busy || active || recordLocked)
      throw Error("Stop the current source before replaying.");
    const { prepareReplay } = await import("./library/replay");
    const request = await prepareReplay(item, settings, spectrum);
    if (request.options) await startMeteorReplay(request, true);
    else await startIqReplay(request, true);
    replayFiles.update({
      file: request.file,
      metadata: request.metadata,
      format: request.source.format,
      rate: String(request.source.sampleRate),
      fast: false,
    });
    setLibraryId(undefined);
    setNotesOpen(false);
  }
  async function startRecording(
    request: RecordingRequest,
    plan?: Schedule,
  ): Promise<string> {
    if (
      recordIntent.current ||
      recordLocked ||
      busy ||
      findLock.current ||
      !active ||
      source === "replay"
    )
      throw Error("Receiver busy or unavailable.");
    if (
      plan &&
      (recording.blob || (recording.metadata && !recording.metadataSaved))
    )
      throw Error("Download or discard the previous capture first.");
    const session = radio.current!;
    const previous = settingsRef.current;
    const current = plan
      ? { ...plan.settings, acceleration: previous.acceleration }
      : previous;
    if (current.sampleRate !== previous.sampleRate)
      throw Error(
        "The saved tuning requires " + current.sampleRate / 1e6 + " MSPS.",
      );
    const originalSource = sourceRef.current;
    const retune =
      !!plan &&
      (JSON.stringify(current) !== JSON.stringify(previous) ||
        JSON.stringify(plan.monitor) !== JSON.stringify(appliedMonitor));
    recordIntent.current = true;
    setError("");
    setRecordPreparing(true);
    let sink: RecordingSink | undefined;
    let restore = false;
    let status = "";
    try {
      sink = await destination(
        request,
        current,
        source === "test" || !!receiver.generated,
        source === "live" ? receiver.format : "cu8",
      );
      if (
        sourceRef.current !== originalSource ||
        settingsRef.current !== previous ||
        !session.isRunning
      )
        throw Error(
          "Receiver changed while preparing storage. Start the recording again.",
        );
      if (retune) {
        temporaryTuning.current = true;
        if (!(await apply(current, plan.monitor, false, undefined, true)))
          throw Error("Could not apply saved tuning.");
        restore = true;
        setRfDraft({
          gain: current.gain ?? 25.4,
          auto: current.gain === null,
          ppm: String(current.ppm),
        });
      }
      const finished = new Promise<RecordingState>((resolve, reject) => {
        try {
          session.startRecording(sink!, request.seconds, resolve);
          sink = undefined;
        } catch (e) {
          reject(e);
        }
      });
      setRecordPreparing(false);
      // Normal completion follows the sample clock. Bound a stalled scheduled
      // stream so it cannot hold the receiver indefinitely.
      const timer = plan
        ? window.setTimeout(
            () => void session.stopRecording("Scheduled capture timed out"),
            (request.seconds + 3) * 1000,
          )
        : undefined;
      if (!plan) recordIntent.current = false;
      let result: RecordingState;
      try {
        result = await finished;
      } finally {
        clearTimeout(timer);
      }
      if (result.reason === "Receiver or decoder configuration changed")
        restore = false;
      status =
        result.phase === "error"
          ? result.reason
          : (result.reason === "Requested duration reached"
              ? "Saved"
              : "Saved · " + result.reason) +
            " · " +
            result.info!.filename;
    } finally {
      if (sink) await sink.abort().catch(() => {});
      if (restore && temporaryTuning.current) {
        if (session.isRunning && sourceRef.current === originalSource) {
          if (!(await apply(previous, appliedMonitor, false, undefined, true)))
            status += " · Could not restore tuning";
        } else {
          setSettings(previous);
        }
        setRfDraft(rfDraft);
      }
      temporaryTuning.current = false;
      recordIntent.current = false;
      setRecordPreparing(false);
    }
    return status;
  }
  async function recordNow(request: RecordingRequest) {
    try {
      await startRecording(request);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setError(e instanceof Error ? e.message : String(e));
    }
  }
  function scheduledRecording(plan: Schedule) {
    return startRecording(
      {
        kind: plan.kind,
        seconds: plan.interval.seconds,
        folder: plan.folder,
        title: plan.name,
        mode: "library",
      },
      plan,
    );
  }
  async function toggleAudio() {
    if (playing) {
      audio.current!.pause();
      setPlaying(false);
      return;
    }
    setAudioBusy(true);
    try {
      await audio.current!.start();
      setPlaying(true);
    } catch (e) {
      setError(
        `Audio could not start: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      setAudioBusy(false);
    }
  }
  const zoom = (factor: number) =>
    setSettings((s) => ({
      ...s,
      span: Math.round(
        Math.max(
          25000,
          Math.min(
            replayView?.sampleRate ?? s.sampleRate,
            Math.min(s.span, replayView?.sampleRate ?? s.sampleRate) * factor,
          ),
        ),
      ),
    }));
  const selectChannel = (channel: number) => {
    if (["gps", "ais", "goes"].includes(settingsRef.current.decoder)) return;
    if (!busy) void apply({ ...settingsRef.current, channel });
  };
  const monitoredPreset = appliedMonitor?.presets.find(
    (p) => p.id === nfmFeed.status?.selectedId,
  );
  const inputRate = replayView?.sampleRate ?? settings.sampleRate;
  // A disconnected SpyServer's last shared slice is not a limit on the next
  // connection. Read and validate its current limits when connecting again.
  const centerLimits =
    sourceOptions.kind === "spyserver" && source !== "live"
      ? { minHz: 0, maxHz: sourceDefaults("spyserver").maxHz }
      : receiver;
  const displaySettings = replayView
    ? { ...replayView.settings, span: Math.min(settings.span, inputRate) }
    : monitoredPreset
      ? {
          ...settings,
          channel: monitoredPreset.frequency,
          bandwidth: monitoredPreset.bandwidth,
        }
      : settings;

  const receiverPanel = (
    <CollapsibleSection
      className="panel receiver-panel"
      title="Receiver"
      expanded={receiverOpen}
      onExpandedChange={setReceiverOpen}
      aria-label="Receiver"
      header={
        <div className="panel-title">
          <h2>
            <Usb size={17} /> Receiver
          </h2>
          <span className="chip">{receiver.transport.toUpperCase()}</span>
        </div>
      }
    >
      <div className="receiver-details">
        <div className="device-icon">
          <Radio size={24} />
        </div>
        <div>
          <strong>{receiver.name}</strong>
          <span>
            {(receiver.minHz / 1e6).toFixed(2)}–
            {(receiver.maxHz / 1e6).toFixed(2)} MHz
          </span>
        </div>
      </div>
      <ReceiverSource
        rate={settings.sampleRate}
        onRateChange={chooseCaptureRate}
        known={
          (!!receiverInfo && receiverInfo.sampleRate === settings.sampleRate) ||
          sourceOptions.kind === "rtl"
        }
        options={sourceOptions}
        info={receiver}
        disabled={active || busy}
        onChange={chooseSource}
      />
      <AccelerationControl
        value={settings.acceleration}
        speechEnabled={speechEnabled}
        disabled={active || busy || speechEnabled}
        onChange={(acceleration) => setSettings((s) => ({ ...s, acceleration }))}
      />
      <div className="capture-row">
        <span>Stream rate</span>
        <strong>
          {(inputRate / 1e6).toFixed(inputRate === SAMPLE_RATE ? 1 : 4)}{" "}
          <small>MSPS</small>
        </strong>
      </div>
      <p className="caption">
        {replayView
          ? "Recorded sample rate."
          : "Actual stream rate; device rate is shown above."}{" "}
        Display span and decoder bandwidth are independent.
      </p>
      {active ? (
        <button
          className="button stop-button"
          disabled={busy}
          onClick={() => void stop()}
        >
          <Square size={15} fill="currentColor" /> Stop{" "}
          {source === "replay"
            ? "replay"
            : source === "test"
              ? "test signal"
              : "receiver"}
        </button>
      ) : (
        <>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void start("live")}
          >
            <Power size={17} />
            {busy
              ? "Connecting…"
              : sourceOptions.kind === "rtl"
                ? "Connect RTL-SDR"
                : sourceOptions.kind === "hackrf"
                  ? "Connect HackRF"
                  : sourceOptions.kind === "spyserver"
                    ? "Connect SpyServer"
                    : "Connect SDR bridge"}
          </button>
          <button
            className="button test-button"
            disabled={busy || settings.sampleRate !== SAMPLE_RATE}
            onClick={() => void start("test")}
          >
            <FlaskConical size={15} />{" "}
            {settings.decoder === "dmr" ? "Try DMR test signal" : settings.decoder === "ais"
              ? "Try AIS test signal"
              : settings.decoder === "gps"
                ? "Try GPS acquisition test"
                : settings.decoder === "adsb"
                  ? "Try ADS-B test signal"
                  : settings.decoder === "meteor"
                    ? "Try Meteor noise test signal"
                    : settings.decoder === "rtl433"
                      ? "Try rtl_433 test signal"
                      : settings.decoder === "ook"
                        ? "Try OOK / ASK test signal"
                        : settings.decoder === "nfm"
                          ? "Try NFM test signal"
                          : settings.decoder === "p25"
                            ? "Try P25 Trunking test signal"
                            : settings.decoder === "wwv"
                              ? "Try WWV test signal"
                              : settings.decoder === "am"
                                ? "Try AM test signal"
                                : settings.decoder === "goes"
                                  ? "Try GOES test signal"
                                  : "Try FM test signal"}
          </button>
        </>
      )}
    </CollapsibleSection>
  );

  return (
    <div className="app-shell">
      <header className="app-header">
        <a className="brand" href="/" aria-label="Spectrum home">
          <div className="brand-mark">
            <AudioLines size={25} strokeWidth={1.7} />
          </div>
          <span>
            Spectrum<span className="brand-sub">SDR ANALYZER</span>
          </span>
        </a>
        <div className="header-right">
          <span className="local-badge">
            <span /> Decoding stays in this browser
          </span>
          <button
            className="app-access-button library-launch"
            aria-label="Recording library"
            title="Recording library"
            aria-haspopup="dialog"
            onClick={() => setLibraryId("")}
          >
            <LibraryBig size={17} />
            <span>Library</span>
          </button>
          <button
            type="button"
            className="app-access-button notes-launch"
            aria-label="Operator's Notes"
            title="Operator's Notes"
            aria-haspopup="dialog"
            aria-expanded={!!notesOpen}
            onClick={() => {
              setNoteTarget(undefined);
              setNotesOpen(true);
            }}
          >
            <NotebookPen size={17} aria-hidden />
            <span>Operator's Notes</span>
          </button>
          <AppAccess canUpdate={!active && !busy && !recordLocked} />
          <button
            className="icon-button help-button"
            onClick={() => setHelp(!help)}
            aria-expanded={help}
            aria-label="Receiver help"
          >
            <CircleHelp size={19} />
          </button>
        </div>
      </header>
      {notesOpen !== null && (
        <Suspense fallback={<p role="status">Opening notes…</p>}>
          <OperatorNotes
            open={notesOpen}
            target={noteTarget}
            onBrowse={setLibraryId}
            onDismiss={() => setNotesOpen(false)}
            settings={displaySettings}
            receiver={
              source === "live"
                ? receiver
                : {
                    ...sourceDefaults(sourceOptions.kind, sourceOptions.iqFormat),
                    nativeRate: settings.sampleRate,
                    sampleRate: settings.sampleRate,
                  }
            }
            blocked={
              source === "replay"
                ? "Stop IQ replay before tuning."
                : recordLocked || recordIntent.current
                  ? "Finish the recording before tuning."
                  : busy
                    ? "Tuning is paused during receiver changes and scans."
                    : undefined
            }
            receiverError={error}
            onTune={(next) => apply(next)}
          />
        </Suspense>
      )}

      {libraryId !== undefined && (
        <Suspense fallback={<p role="status">Opening library…</p>}>
          <Library
            focusId={libraryId}
            blocked={active || busy || recordLocked}
            playing={source === "replay" ? replay?.name : undefined}
            onClose={() => setLibraryId(undefined)}
            onReplay={replayAsset}
            onNote={notesOpen ? undefined : openNote}
          />
        </Suspense>
      )}
      <main>
        {!phoneLayout && (
          <div className="page-heading">
            <div>
              <div className="eyebrow">THE RADIO SPECTRUM, IN YOUR BROWSER</div>
              <h1>Explore the airwaves.</h1>
              <p>Tune in, take a closer look, and decode what you find.</p>
            </div>
            <div className={`connection-pill ${active ? "connected" : ""}`}>
              <span />
              {searchMode
                ? searchMode === "dmr"
                  ? "Discovering DMR channels…"
                  : "Finding frequency…"
                : busy
                  ? "Applying…"
                  : source === "live"
                    ? `${receiver.name} connected`
                    : source === "replay"
                      ? "Replaying local I/Q"
                      : source === "test"
                        ? "Generated test signal"
                        : "Receiver disconnected"}
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="error-banner">
            <span>{error}</span>
            <button
              className="icon-button"
              aria-label="Dismiss error"
              onClick={() => setError("")}
            >
              <X size={17} />
            </button>
          </div>
        )}
        {help && (
          <div className="help-panel">
            <div>
              <h2>Connect your radio</h2>
              <p>
                Choose RTL-SDR or HackRF over USB in Chrome or Edge, or a
                SoapySDR bridge, close other SDR applications, then choose your
                receiver in the USB picker. Linux users can run{" "}
                <code>bash scripts/prepare-usb.sh</code> if the TV driver holds
                the interface.
              </p>
            </div>
            <div>
              <h2>Three independent controls</h2>
              <p>
                <strong>Center frequency</strong> tunes the hardware.{" "}
                <strong>Display span</strong> zooms within the captured band.{" "}
                <strong>Decoder frequency</strong> selects a channel in that
                capture. Click the spectrum or use the frequency field. WFM
                automatically decodes stereo when a stable pilot is present,
                with a mono fallback for weak signals.
              </p>
            </div>
          </div>
        )}

        <div className="workspace">
          {phoneLayout && receiverPanel}
          <div className="analyzer panel">
            <CollapsibleSection
              title="Spectrum & waterfall"
              aria-label="Spectrum analyzer"
              className="spectrum-section"
              expanded={spectrumOpen}
              onExpandedChange={(open) => {
                setSpectrumOpen(open);
                setFrozen(false);
              }}
            >
              <div className="tuning-bar">
                <form
                  className="center-tuner"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void apply(moveCenter(settings, Number(centerInput) * 1e6));
                  }}
                >
                  <label htmlFor="center">CENTER FREQUENCY</label>
                  <div className="frequency-input">
                    <input
                      id="center"
                      type="number"
                      min={centerLimits.minHz / 1e6}
                      max={centerLimits.maxHz / 1e6}
                      step="0.0001"
                      value={
                        source === "replay" && replayView
                          ? mhz(replayView.settings.center)
                          : centerInput
                      }
                      onChange={(e) => setCenterInput(e.target.value)}
                      disabled={busy || source === "replay"}
                    />
                    <span>MHz</span>
                    <button
                      type="submit"
                      className="tune-button"
                      disabled={busy || source === "replay"}
                    >
                      Tune
                    </button>
                  </div>
                </form>
                <div className="span-control">
                  <label htmlFor="span">DISPLAY SPAN</label>
                  <div className="span-input">
                    <button
                      className="icon-button"
                      aria-label="Zoom in"
                      onClick={() => zoom(0.5)}
                      disabled={displaySettings.span <= 25000}
                    >
                      <Minus size={15} />
                    </button>
                    <div className="select-wrap">
                      <select
                        id="span"
                        value={displaySettings.span}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            span: Number(e.target.value),
                          }))
                        }
                      >
                        {[
                          ...new Set([
                            20000000,
                            16000000,
                            12000000,
                            10000000,
                            8000000,
                            6000000,
                            4000000,
                            SAMPLE_RATE,
                            1200000,
                            600000,
                            300000,
                            150000,
                            75000,
                            25000,
                            displaySettings.span,
                            inputRate,
                          ]),
                        ]
                          .filter((v) => v <= inputRate)
                          .sort((a, b) => b - a)
                          .map((v) => (
                            <option key={v} value={v}>
                              {spanLabel(v)}
                            </option>
                          ))}
                      </select>
                      <ChevronDown size={13} />
                    </div>
                    <button
                      className="icon-button"
                      aria-label="Zoom out"
                      onClick={() => zoom(2)}
                      disabled={displaySettings.span >= inputRate}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="spectrum-visibility">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={spectrumVisible}
                    aria-controls="rf-spectrum"
                    onChange={(e) => {
                      setSpectrumVisible(e.target.checked);
                      setFrozen(false);
                    }}
                  />
                  Show spectrum &amp; waterfall
                </label>
              </div>
              <div id="rf-spectrum" hidden={!spectrumDisplayed}>
                {spectrumDisplayed && (
                  <>
                    <Spectrum
                      data={fft}
                      candidates={findCandidates}
                      sampleRate={inputRate}
                      settings={displaySettings}
                      source={source}
                      floor={floor}
                      frozen={frozen}
                      peakHold={peakHold}
                      onChannel={selectChannel}
                      onFreeze={() => setFrozen(!frozen)}
                      onReset={() => setFrozen(false)}
                    />
                    <div className="plot-footer">
                      <span>
                        <span className="trace-dot" />
                        {frozen
                          ? "View frozen · reception continues"
                          : active
                            ? source === "replay"
                              ? `Recorded I/Q · ${(inputRate / 1e6).toFixed(4)} MSPS`
                              : source === "test"
                                ? settings.decoder === "dmr" ? "Generated DMR IQ · voice tones and fleet" : settings.decoder === "ais"
                                  ? "Generated AIS IQ · demonstration vessels"
                                  : settings.decoder === "gps"
                                    ? "Generated GPS IQ · PRN 1 acquisition test, no position data"
                                    : settings.decoder === "adsb"
                                      ? "Generated ADS-B IQ · synthetic aircraft"
                                      : settings.decoder === "meteor"
                                        ? "Generated noise · acquisition test, no satellite imagery"
                                        : settings.decoder === "wwv"
                                          ? `Synthetic WWV IQ · ${testSpeed}×`
                                          : settings.decoder === "rtl433"
                                            ? "Generated rtl_433 IQ · OOK + FSK devices"
                                            : settings.decoder === "ook"
                                              ? "Generated OOK / ASK IQ · PWM test payload A6"
                                              : settings.decoder === "nfm"
                                                ? "Generated NFM IQ · scheduled FRS test calls"
                                                : settings.decoder === "p25"
                                                  ? "Generated P25 IQ · test vocoder data"
                                                  : settings.decoder === "am"
                                                    ? "Synthetic AM IQ · 1 kHz tone + adjacent station"
                                                    : settings.decoder ===
                                                        "goes"
                                                      ? "Generated GOES IQ · simulated image and bulletin"
                                                      : "Synthetic IQ · L 1 kHz / R 2 kHz"
                                : "Live IQ stream"
                            : metrics.samples
                              ? "Stopped · last received spectrum"
                              : "Waiting for receiver"}
                      </span>
                      <span>
                        {FFT_SIZE.toLocaleString()} FFT <b>·</b>{" "}
                        {Math.round(inputRate / FFT_SIZE)} Hz / bin
                      </span>
                    </div>
                    <div className="display-options">
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={peakHold}
                          onChange={(e) => setPeakHold(e.target.checked)}
                        />{" "}
                        Peak hold
                      </label>
                      <label className="floor-control">
                        Display floor{" "}
                        <input
                          aria-label="Display floor"
                          type="range"
                          min="-120"
                          max="-60"
                          step="5"
                          value={floor}
                          onChange={(e) => setFloor(Number(e.target.value))}
                        />
                        <span>{floor} dBFS</span>
                      </label>
                      <PlotRefresh
                        fps={plots.spectrumFps}
                        onChange={(spectrumFps) =>
                          setPlots((p) => ({ ...p, spectrumFps }))
                        }
                      />
                      <span className="spectrum-hint">
                        {settings.decoder === "dmr" ? "DMR · both slots" : settings.decoder === "ais"
                          ? "AIS 1 · 161.975 MHz / AIS 2 · 162.025 MHz"
                          : settings.decoder === "gps"
                            ? settings.gps.signal === "l2c"
                              ? "GPS L2C · fixed 1227.600 MHz"
                              : "GPS L1 · fixed 1575.420 MHz"
                            : settings.decoder === "goes"
                              ? "GOES HRIT · fixed 1694.1 MHz"
                              : "Click spectrum to tune decoder"}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </CollapsibleSection>
            {settings.decoder === "goes" && (
              <Suspense
                fallback={<p className="caption">Loading GOES receiver…</p>}
              >
                <GoesPanel
                  archive={goes}
                  settings={settings}
                  active={active}
                  busy={busy}
                  replay={replay}
                  onReplay={startIqReplay}
                  onStop={stop}
                />
              </Suspense>
            )}
            {settings.decoder === "dmr" && (
              <Suspense fallback={<p className="caption">Loading DMR…</p>}>
                <DmrPanel
                  batch={dmr}
                  receiver={receiver}
                  onAcquire={acquireSurvey}
                  fixed={
                    recordLocked || source === "replay" || source === "test" ||
                    receiver.canControl === false
                  }
                  playing={playing}
                  onControls={setDmrControls}
                  settings={settings}
                  active={active}
                  busy={busy || recordLocked}
                  replay={replay}
                  onApply={(options, tune) =>
                    apply({ ...settingsRef.current, ...tune, dmr: options })
                  }
                  onReplay={startIqReplay}
                  onStop={stop}
                />
              </Suspense>
            )}
            {settings.decoder === "ais" && (
              <Suspense
                fallback={
                  <p className="caption">Loading AIS vessel tracker…</p>
                }
              >
                <AisPanel
                  batch={ais}
                  settings={settings}
                  active={active}
                  busy={busy}
                  backlog={metrics.backlog}
                  replay={replay}
                  onApply={(options) =>
                    apply({
                      ...settingsRef.current,
                      ais: options,
                      channel:
                        options.channels === "both"
                          ? AIS_CENTER
                          : AIS_CHANNELS[options.channels],
                      bandwidth: options.channels === "both" ? 75000 : 25000,
                    })
                  }
                  onReplay={startIqReplay}
                  onStop={stop}
                />
              </Suspense>
            )}
            {settings.decoder === "gps" && (
              <Suspense
                fallback={
                  <p className="caption">Loading GPS receiver panel…</p>
                }
              >
                <GpsPanel
                  key={settings.gps.signal}
                  batch={gps?.signal === settings.gps.signal ? gps : null}
                  diagnostics={
                    gps?.signal === settings.gps.signal
                      ? radio.current.gpsDiagnostics
                      : undefined
                  }
                  settings={settings}
                  active={active}
                  busy={busy}
                  replay={replay}
                  onApply={(options) =>
                    apply(applyGpsOptions(settingsRef.current, options))
                  }
                  onReplay={startIqReplay}
                  onStop={stop}
                />
              </Suspense>
            )}
            {settings.decoder === "adsb" && (
              <Suspense
                fallback={<p className="caption">Loading aircraft tracker…</p>}
              >
                <AdsbPanel
                  queue={adsbQueue}
                  session={sameSession}
                  settings={settings}
                  busy={busy}
                  active={active}
                  backlog={metrics.backlog}
                  onSettings={(s) => void apply(s)}
                  onReplay={startIqReplay}
                  replay={replay}
                  onStop={stop}
                />
              </Suspense>
            )}
            {settings.decoder === "meteor" && (
              <Suspense
                fallback={<p className="caption">Loading Meteor controls…</p>}
              >
                <MeteorPanel
                  settings={settings}
                  passSettings={displaySettings}
                  onNote={openNote}
                  capture={
                    replayView?.settings.decoder === "meteor"
                      ? replay?.name
                      : meteorCapture
                  }
                  status={meteorStatus}
                  images={meteorImages}
                  constellation={meteorConstellation}
                  source={source}
                  busy={busy}
                  replay={replay}
                  onReplay={startMeteorReplay}
                  onBiasControl={meteorBiasControl}
                  onApply={(meteor, frequency) =>
                    apply({
                      ...settings,
                      meteor,
                      ...(frequency === undefined
                        ? {}
                        : { channel: frequency, center: frequency - 150000 }),
                    })
                  }
                />
              </Suspense>
            )}
            {settings.decoder === "wwv" && (
              <WwvPanel
                status={wwv}
                active={active}
                test={wwvOrigin === "test"}
                testSpeed={testSpeed}
              />
            )}
            <Suspense fallback={null}>
              <SamePanel
                settings={settings}
                queue={sameQueue}
                sessionKey={sameSession}
                active={active}
                busy={busy}
                onReplay={startIqReplay}
                replay={replay}
                onStop={stop}
                onOptions={(same) => {
                  radio.current!.setSameOptions(same);
                  setSettings((s) => ({ ...s, same }));
                }}
              />
            </Suspense>
            {settings.decoder === "wfm" && (
              <>
                <MultiplexSpectrumView
                  data={multiplex}
                  options={plots.multiplex}
                  onOptionsChange={(multiplex) =>
                    setPlots((p) => ({ ...p, multiplex }))
                  }
                  acceleration={settings.acceleration}
                  active={active}
                  test={source === "test"}
                  expanded={multiplexOpen}
                  onExpandedChange={setMultiplexOpen}
                />
                <RdsPanel
                  status={rds}
                  enabled={settings.rds}
                  active={active}
                  test={rdsTest}
                />
              </>
            )}
            {settings.decoder === "rtl433" && (
              <Rtl433Panel
                status={rtlStatus}
                protocols={rtlProtocols}
                messages={rtlMessages}
                options={settings.rtl433}
                active={active}
                test={rtlTest}
                busy={busy}
                onApply={(rtl433) => void apply({ ...settings, rtl433 })}
                onClear={() => {
                  rtlPending.current = [];
                  setRtlMessages([]);
                }}
              />
            )}
            {settings.decoder === "ook" && (
              <OokPanel
                status={ookStatus}
                captures={ookCaptures}
                options={settings.ook}
                active={active}
                test={ookTest}
                busy={busy}
                onApply={(ook) => apply({ ...settings, ook })}
                onClear={() => {
                  ookPending.current = [];
                  setOokCaptures([]);
                }}
              />
            )}
            {settings.decoder === "nfm" && (
              <NfmPanel
                status={nfmFeed.status}
                active={active}
                test={nfmTest}
              />
            )}
            {settings.decoder === "p25" && (
              <P25Panel
                key={primary}
                sites={profiles.sites}
                legacy={primary === profiles.legacyPrimary}
                mix={p25Mix}
                onMix={setP25Mix}
                playing={playing}
                config={p25Config}
                onChange={setP25Config}
                feed={p25Feed}
                generation={p25Generation}
                test={p25Test}
                active={active}
                control={settings.channel}
                onTune={tuneP25}
              />
            )}
          </div>

          <aside className="sidebar">
            {!phoneLayout && receiverPanel}

            <CollapsibleSection
              className="panel decoder-panel"
              title="Decode as…"
              aria-label="Decode as…"
              header={
                <div className="panel-title">
                  <h2>
                    <AudioLines size={18} /> Decode as…
                  </h2>
                  <span className="chip wasm-chip">WASM</span>
                </div>
              }
            >
              <label className="field-label" htmlFor="decoder">
                Decoder
              </label>
              <div className="select-wrap full">
                <select
                  id="decoder"
                  value={settings.decoder}
                  disabled={busy || source === "replay"}
                  onChange={(e) => {
                    const decoder = e.target.value as Settings["decoder"];
                    void apply(
                      selectDecoder(settings, decoder, profiles.lastControl),
                    );
                  }}
                >
                  {decoders.map((d) => (
                    <option
                      key={d.id}
                      value={d.id}
                      disabled={
                        !!compatibility(d, {
                          ...receiver,
                          sampleRate: settings.sampleRate,
                          availableSampleRate: Math.min(
                            receiver.maxNativeRate ?? receiver.nativeRate,
                            settings.sampleRate,
                          ),
                        })
                      }
                      title={
                        compatibility(d, {
                          ...receiver,
                          sampleRate: settings.sampleRate,
                          availableSampleRate: Math.min(
                            receiver.maxNativeRate ?? receiver.nativeRate,
                            settings.sampleRate,
                          ),
                        }) ?? undefined
                      }
                    >
                      {d.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>
              <p className="decoder-description">
                {decoders.find((d) => d.id === settings.decoder)?.description}
              </p>
              {settings.decoder === "am" && (
                <p className="caption" style={{ marginBottom: 16 }}>
                  Current tuner path: {(receiver.minHz / 1e6).toFixed(2)}–
                  {(receiver.maxHz / 1e6).toFixed(2)} MHz. Selecting AM
                  preserves your tuned frequency.
                </p>
              )}
              <fieldset
                disabled={
                  settings.decoder === "none" ||
                  settings.decoder === "adsb" ||
                  settings.decoder === "gps" ||
                  settings.decoder === "ais" ||
                  settings.decoder === "goes" ||
                  busy ||
                  source === "replay"
                }
                className="decoder-fields"
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void apply({
                      ...settings,
                      channel: Number(channelInput) * 1e6,
                    });
                  }}
                >
                  <label className="field-label" htmlFor="channel">
                    {appliedMonitor
                      ? monitoredPreset
                        ? "Selected audio frequency"
                        : "Bank reference frequency"
                      : settings.decoder === "p25"
                        ? "Control frequency"
                        : "Decoder frequency"}
                  </label>
                  <div className="channel-input">
                    <input
                      id="channel"
                      type="number"
                      step={settings.decoder === "p25" ? "0.000001" : "0.0001"}
                      value={
                        appliedMonitor
                          ? mhz(displaySettings.channel)
                          : channelInput
                      }
                      readOnly={!!appliedMonitor}
                      onChange={(e) => setChannelInput(e.target.value)}
                    />
                    <span>MHz</span>
                    <button
                      type="submit"
                      aria-label="Tune decoder"
                      disabled={!!appliedMonitor}
                    >
                      Set
                    </button>
                  </div>
                </form>
                <div className="two-fields">
                  <div>
                    <label className="field-label" htmlFor="bandwidth">
                      Channel width
                    </label>
                    <div className="select-wrap full">
                      <select
                        id="bandwidth"
                        disabled={!!appliedMonitor}
                        value={displaySettings.bandwidth}
                        onChange={(e) =>
                          void apply({
                            ...settings,
                            bandwidth: Number(e.target.value),
                          })
                        }
                      >
                        {(decoders.find((d) => d.id === settings.decoder)
                          ?.bandwidths.length
                          ? decoders.find((d) => d.id === settings.decoder)!
                              .bandwidths
                          : [settings.bandwidth]
                        ).map((v) => (
                          <option key={v} value={v}>
                            {v / 1000} kHz
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={13} />
                    </div>
                  </div>
                  {settings.decoder === "wfm" && (
                    <div>
                      <label className="field-label" htmlFor="deemphasis">
                        De-emphasis
                      </label>
                      <div className="select-wrap full">
                        <select
                          id="deemphasis"
                          value={settings.deemphasis}
                          onChange={(e) =>
                            void apply({
                              ...settings,
                              deemphasis: Number(e.target.value),
                            })
                          }
                        >
                          <option value="75">75 µs · US</option>
                          <option value="50">50 µs · EU</option>
                          <option value="0">Off</option>
                        </select>
                        <ChevronDown size={13} />
                      </div>
                    </div>
                  )}
                </div>
                {settings.decoder === "wfm" && (
                  <div className="mode-field">
                    <label className="field-label" htmlFor="audio-mode">
                      Audio mode
                    </label>
                    <div className="select-wrap full">
                      <select
                        id="audio-mode"
                        disabled={busy}
                        value={settings.stereo ? "auto" : "mono"}
                        onChange={(e) => {
                          const stereo = e.target.value === "auto";
                          radio.current!.setWfmStereo(stereo);
                          setSettings((previous) => ({ ...previous, stereo }));
                        }}
                      >
                        <option value="auto">
                          Auto stereo · mono fallback
                        </option>
                        <option value="mono">Mono · force mono output</option>
                      </select>
                      <ChevronDown size={13} />
                    </div>
                  </div>
                )}
                {settings.decoder === "wfm" && (
                  <label className="checkbox-label rds-toggle">
                    <input
                      type="checkbox"
                      checked={settings.rds}
                      disabled={busy}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        radio.current!.setWfmRds(enabled);
                        pendingRds.current = null;
                        setRds(null);
                        setSettings((previous) => ({
                          ...previous,
                          rds: enabled,
                        }));
                      }}
                    />
                    Decode RDS/RBDS
                  </label>
                )}
                {settings.decoder === "nfm" && (
                  <div className="nfm-controls">
                    <SquelchSelect
                      value={
                        monitoredPreset
                          ? monitoredPreset.squelch
                          : settings.squelch
                      }
                      onChange={(squelch) =>
                        void apply({ ...settings, squelch })
                      }
                      disabled={busy || !!appliedMonitor}
                    />
                    <label className="preset-field">
                      FM deviation
                      <select
                        aria-label="FM deviation"
                        value={
                          monitoredPreset?.deviation ?? settings.nfmDeviation
                        }
                        disabled={busy || !!appliedMonitor}
                        onChange={(e) =>
                          void apply({
                            ...settings,
                            nfmDeviation: Number(e.target.value),
                          })
                        }
                      >
                        {[2500, 5000, 7500].map((v) => (
                          <option key={v} value={v}>
                            ±{v / 1000} kHz
                          </option>
                        ))}
                      </select>
                    </label>
                    <ToneSelect
                      value={
                        monitoredPreset ? monitoredPreset.tone : settings.tone
                      }
                      onChange={(tone) => void apply({ ...settings, tone })}
                      disabled={busy || !!appliedMonitor}
                    />
                    <p className="caption">
                      {appliedMonitor
                        ? "Edit per-channel settings in the preset bank below."
                        : "300–3,200 Hz voice audio · 750 µs de-emphasis. Codes are detected even with Any code selected."}
                    </p>
                  </div>
                )}
                {settings.decoder === "wwv" && (
                  <div className="wwv-controls">
                    <label className="field-label">WWV carrier presets</label>
                    <div className="wwv-presets">
                      {wwvFrequencies.map((hz) => (
                        <button
                          key={hz}
                          disabled={busy || hz < receiver.minHz}
                          title={
                            hz < receiver.minHz
                              ? "Below this receiver's minimum frequency; select an HF-capable source or use an upconverter"
                              : "Tune WWV 25 MHz"
                          }
                          onClick={() =>
                            void apply({
                              ...settings,
                              center: hz + 50000,
                              channel: hz,
                              span: 150000,
                            })
                          }
                        >
                          {hz / 1e6} MHz
                        </button>
                      ))}
                    </div>
                    <p className="caption">
                      25 MHz fits this tuner. Lower WWV frequencies need
                      HF-capable hardware or an upconverter. The 25 MHz
                      broadcast is experimental.
                    </p>
                    <label className="field-label" htmlFor="test-speed">
                      WWV test speed
                    </label>
                    <div className="select-wrap full">
                      <select
                        id="test-speed"
                        value={testSpeed}
                        onChange={(e) => {
                          const speed = Number(e.target.value);
                          setTestSpeed(speed);
                          radio.current!.setTestSpeed(speed);
                          if (source === "test" && speed > 1) {
                            audio.current!.pause();
                            setPlaying(false);
                          }
                        }}
                      >
                        <option value="16">
                          16× · time-code test, muted audio
                        </option>
                        <option value="1">
                          1× · real-time test with audio
                        </option>
                      </select>
                      <ChevronDown size={13} />
                    </div>
                  </div>
                )}
                {settings.decoder === "p25" && (
                  <div className="wwv-controls">
                    {profileSaveFailed && (
                      <p role="alert" className="p25-error">
                        Browser storage unavailable. Changes to P25 profiles are
                        temporary.
                      </p>
                    )}
                    <P25SiteControls
                      key={primary}
                      sites={profiles.sites}
                      config={p25Config}
                      control={settings.channel}
                      onTune={tuneP25}
                      onSave={setP25Config}
                    />
                    <label className="checkbox-label p25-auto-center">
                      <input
                        type="checkbox"
                        aria-label="Auto-center active talkgroups"
                        checked={p25Config.autoCenter !== false}
                        onChange={(e) => {
                          const autoCenter = e.target.checked;
                          setP25Config((c) => ({ ...c, autoCenter }));
                          setSettings((previous) => ({
                            ...previous,
                            p25AutoCenter: autoCenter,
                          }));
                        }}
                      />
                      Auto-center active talkgroups
                    </label>
                    <p className="caption">
                      {recordLocked && p25Config.autoCenter !== false
                        ? "Auto-centering paused while recording."
                        : "Fits more enabled voice channels alongside the control channel. Channels too far apart cannot share the 2.4 MHz capture. Retunes can briefly interrupt audio."}
                    </p>
                    <label className="checkbox-label p25-auto-center">
                      <input
                        type="checkbox"
                        aria-label="Automatically find control channel"
                        checked={p25Config.autoControl === true}
                        onChange={(event) =>
                          setP25Config((previous) => ({
                            ...previous,
                            autoControl: event.target.checked,
                          }))
                        }
                      />
                      Automatically find control channel
                    </label>
                    <p
                      className="caption"
                      role="status"
                      data-testid="p25-control-search"
                    >
                      {recordLocked && p25Config.autoControl
                        ? "Control-channel search paused while recording."
                        : controlSearchMessage ||
                          "When enabled, loss of control lock for 5 seconds starts a search through learned site controls and saved frequencies. Search pauses during receiver changes or stalled input."}
                    </p>
                  </div>
                )}
              </fieldset>
              <div className="audio-section">
                <div
                  className={`stereo-status ${active && metrics.stereo ? "locked" : ""}`}
                  role="status"
                >
                  <span>Output</span>
                  <strong>
                    {!active || settings.decoder === "none"
                      ? "—"
                      : settings.decoder === "dmr" ? "AMBE+2 · packets · fleet" : settings.decoder === "ais"
                        ? "Vessels · AIS 1 / AIS 2"
                        : settings.decoder === "gps"
                          ? "GPS observations · navigation / position"
                          : settings.decoder === "adsb"
                            ? "Aircraft · Mode S / ADS-B"
                            : settings.decoder === "meteor"
                              ? "Satellite images · LRPT"
                              : settings.decoder === "rtl433"
                                ? "Device messages · JSON"
                                : settings.decoder === "ook"
                                  ? "Pulse timings + interpreted data"
                                  : settings.decoder === "nfm"
                                    ? "Mono · narrowband FM"
                                    : settings.decoder === "p25"
                                      ? "P25 · IMBE / AMBE+2"
                                      : settings.decoder === "wwv"
                                        ? "Mono · AM voice + time code"
                                        : settings.decoder === "am"
                                          ? "Mono · AM envelope"
                                          : settings.decoder === "goes"
                                            ? "HRIT imagery · EMWIN files"
                                            : !settings.stereo
                                              ? "Mono · forced"
                                              : metrics.stereo
                                                ? "Stereo · pilot locked"
                                                : "Mono · awaiting stereo pilot"}
                  </strong>
                </div>
                <button
                  className={`button ${playing ? "audio-playing" : "audio-button"}`}
                  onClick={() => void toggleAudio()}
                  disabled={
                    !active ||
                    !decoders
                      .find((d) => d.id === settings.decoder)
                      ?.outputs.includes("audio") ||
                    busy ||
                    audioBusy ||
                    (settings.decoder === "dmr" && source === "replay" && !!dmr?.fast) ||
                    (source === "test" &&
                      settings.decoder === "wwv" &&
                      testSpeed > 1)
                  }
                >
                  {playing ? (
                    <Square size={14} fill="currentColor" />
                  ) : (
                    <Headphones size={17} />
                  )}
                  {audioBusy
                    ? "Starting audio…"
                    : playing
                      ? "Pause audio"
                      : "Play audio"}
                  {playing && (
                    <span className="audio-animation">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </button>
                <div className="volume-control">
                  <Volume2 size={16} />
                  <input
                    aria-label="Audio volume"
                    type="range"
                    min="0"
                    max="100"
                    value={volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      audio.current!.setVolume(v / 100);
                    }}
                  />
                  <span>{volume}%</span>
                </div>
                <span className="audio-caption">
                  {settings.decoder === "dmr" ? "Use Now Playing to mix DMR slots" : settings.decoder === "ais"
                    ? "Vessel decoder · inspect AIS positions and raw messages"
                    : settings.decoder === "gps"
                      ? "GPS decoder · inspect RF observations, navigation and position"
                      : settings.decoder === "adsb"
                        ? "Aircraft decoder · inspect the aircraft map and raw frames"
                        : settings.decoder === "meteor"
                          ? "Image decoder · inspect satellite channels below the spectrum"
                          : settings.decoder === "rtl433"
                            ? "Data decoder · inspect device messages below the spectrum"
                            : settings.decoder === "ook"
                              ? "Data decoder · inspect captured bursts below the spectrum"
                              : settings.decoder === "goes"
                                ? "Image and data decoder · inspect received products below the spectrum"
                                : source === "test" &&
                                    settings.decoder === "wwv" &&
                                    testSpeed > 1
                                  ? "Switch the WWV test to 1× to hear audio"
                                  : playing
                                    ? `48 kHz PCM · ${metrics.stereo ? "stereo" : "mono"} · ${source === "test" ? "generated test tones" : settings.decoder.toUpperCase()}`
                                    : "Audio starts only when you press play"}
                </span>
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              className="panel rf-panel"
              title="RF settings"
              aria-label="RF settings"
              header={
                <div className="panel-title">
                  <h2>
                    <SlidersHorizontal size={17} /> RF settings
                  </h2>
                </div>
              }
            >
              <div className="gain-heading">
                <label htmlFor="gain">
                  {receiver.gain.unit === "index" ? "Gain index" : "Tuner gain"}
                </label>
                <strong>
                  {rfDraft.auto
                    ? "Auto"
                    : `${rfDraft.gain.toFixed(receiver.gain.unit ? 0 : 1)} ${receiver.gain.unit ?? "dB"}`}
                </strong>
              </div>
              <input
                id="gain"
                className="gain-slider"
                type="range"
                min={receiver.gain.min}
                max={receiver.gain.max}
                step={receiver.gain.step}
                value={rfDraft.gain}
                disabled={busy || rfDraft.auto}
                onChange={(e) =>
                  setRfDraft((s) => ({ ...s, gain: Number(e.target.value) }))
                }
              />
              <div className="gain-ends">
                <span>
                  {receiver.gain.min} {receiver.gain.unit ?? "dB"}
                </span>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={rfDraft.auto}
                    disabled={busy || !receiver.gain.auto}
                    onChange={(e) =>
                      setRfDraft((s) => ({ ...s, auto: e.target.checked }))
                    }
                  />{" "}
                  Auto gain
                </label>
                <span>
                  {receiver.gain.max} {receiver.gain.unit ?? "dB"}
                </span>
              </div>
              <div className="ppm-row">
                <label htmlFor="ppm">Frequency correction</label>
                <div>
                  <input
                    id="ppm"
                    type="number"
                    min="-200"
                    max="200"
                    value={rfDraft.ppm}
                    disabled={busy || !receiver.ppm}
                    onChange={(e) =>
                      setRfDraft((s) => ({ ...s, ppm: e.target.value }))
                    }
                  />
                  <span>ppm</span>
                </div>
              </div>
              <button
                className="button rf-apply"
                disabled={busy || !rfPending}
                onClick={() =>
                  void apply(
                    {
                      ...settings,
                      gain: rfDraft.auto ? null : rfDraft.gain,
                      ppm: Number(rfDraft.ppm),
                    },
                    appliedMonitor,
                  )
                }
              >
                Apply RF settings
              </button>
              <p
                className={`caption ${rfPending ? "warning-text" : ""}`}
                data-testid="applied-rf-settings"
              >
                {source === "live" ? "Applied" : "Saved"}:{" "}
                {settings.gain === null
                  ? "Auto gain"
                  : `${settings.gain.toFixed(receiver.gain.unit ? 0 : 1)} ${receiver.gain.unit ?? "dB"}`}{" "}
                · {settings.ppm} ppm{rfPending ? " · Pending RF changes" : ""}
              </p>
              <p className="caption">
                {sourceOptions.kind === "spyserver"
                  ? "Gain is a server index. Device gain may be fixed when sharing a receiver."
                  : sourceOptions.kind === "soapy"
                    ? "Gain follows the native driver. Antenna power is not controlled by the bridge."
                    : "Bias tee off. Gain rounds to a supported hardware step."}
              </p>
            </CollapsibleSection>

            <RecordingPanel
              format={source === "live" ? receiver.format : "cu8"}
              sampleRate={settings.sampleRate}
              receiver={receiver}
              state={recording}
              active={active && source !== "replay"}
              busy={busy || source === "replay"}
              preparing={recordPreparing}
              target={{
                settings,
                monitor: appliedMonitor,
                generated: source === "test" || !!receiver.generated,
              }}
              onScheduled={scheduledRecording}
              onStart={recordNow}
              onLibrary={() => setLibraryId("")}
              onStop={() => radio.current!.stopRecording()}
              onClear={() => radio.current!.clearRecording()}
            />
            {settings.decoder === "none" && (
              <SpectrumReplay
                settings={settings}
                active={active}
                busy={busy}
                replay={replay}
                onReplay={startIqReplay}
                onStop={stop}
              />
            )}
          </aside>

          <PresetPanel
            settings={settings}
            source={source === "replay" ? "idle" : source}
            busy={busy || recordLocked}
            scanPaused={recordLocked}
            feed={nfmFeed}
            generation={p25Generation}
            applied={appliedMonitor}
            onTune={(p) => apply(presetSettings(p, settingsRef.current))}
            onMonitor={(monitor, center) => {
              const p = monitor.presets[0];
              const next = {
                ...presetSettings(p, settingsRef.current),
                center,
                span: SAMPLE_RATE,
              };
              return active
                ? apply(next, monitor)
                : start(
                    "live",
                    {
                      ...next,
                      gain: rfDraft.auto ? null : rfDraft.gain,
                      ppm: Number(rfDraft.ppm),
                    },
                    monitor,
                  );
            }}
            onStopMonitor={() => {
              const selected =
                appliedMonitor?.presets.find(
                  (p) => p.id === nfmFeed.status?.selectedId,
                ) ?? appliedMonitor?.presets[0];
              return apply(
                selected
                  ? presetSettings(selected, settingsRef.current)
                  : settingsRef.current,
              );
            }}
            onHold={(id) => {
              radio.current!.setNfmHold(id);
              audio.current!.clear();
              setAppliedMonitor((c) => (c ? { ...c, holdId: id } : null));
            }}
          />

          <CollapsibleSection
            title="Signal monitor"
            header={
              <div className="signal-strip-heading">
                <Activity size={18} />
                <span>Signal monitor</span>
                <small>
                  {active
                    ? source === "test"
                      ? "TEST SOURCE"
                      : "RECEIVING"
                    : "IDLE"}
                </small>
              </div>
            }
            className="signal-strip panel"
            aria-label="Signal measurements"
          >
            <div className="measurement">
              <span>Input power</span>
              <strong>
                {active && metrics.samples ? metrics.rms.toFixed(1) : "—"}{" "}
                <small>dBFS</small>
              </strong>
            </div>
            <div className="measurement">
              <span>
                {sourceOptions.kind === "soapy"
                  ? "Converted IQ clipping"
                  : "ADC clipping"}
              </span>
              <strong
                className={active && metrics.clipping > 1 ? "warning-text" : ""}
              >
                {active && metrics.samples ? metrics.clipping.toFixed(2) : "—"}{" "}
                <small>%</small>
              </strong>
            </div>
            <div className="measurement">
              <span>DSP processing</span>
              <strong>
                {active && metrics.samples ? Math.round(metrics.cpu) : "—"}{" "}
                <small>% of block time</small>
              </strong>
            </div>
            <div className="measurement">
              <span>Worker backlog</span>
              <strong>
                {active ? metrics.backlog : "—"} <small>blocks</small>
              </strong>
            </div>
          </CollapsibleSection>
        </div>
        <Suspense
          fallback={<p className="caption">Loading transcription controls…</p>}
        >
          <TranscriptionPanel controller={transcription.current!} />
        </Suspense>
        <FindFrequency
          settings={settings}
          receiver={receiver}
          live={source === "live"}
          disabled={
            receiverBusy || searchMode === "dmr" || recordLocked ||
            (active && source !== "live")
          }
          onAcquire={acquireFrequencySearch}
          onCandidates={setFindCandidates}
          onTune={async (c) => {
            // Return to spectrum-only exploration; decoding remains a separate choice.
            const limit = (
              receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]
            ).find(([lo, hi]) => c.frequency >= lo && c.frequency <= hi)!;
            const center = Math.round(
              Math.max(
                limit[0],
                Math.min(
                  limit[1],
                  c.frequency -
                    Math.min(settings.sampleRate, receiver.nativeRate) * 0.2,
                ),
              ),
            );
            if (
              !(await apply({
                ...settingsRef.current,
                decoder: "none",
                center,
                channel: Math.round(c.frequency),
                span: settings.sampleRate,
              }))
            )
              throw Error(
                "Could not tune the candidate. Check the receiver connection and try again.",
              );
          }}
        />
        <footer className="app-footer">
          <span>
            <Cpu size={14} /> SDR + WebAssembly + Web Audio
          </span>
          <span>
            Power is relative dBFS, not calibrated dBm.{" "}
            <span className="footer-divider">/</span> {AUDIO_RATE / 1000} kHz
            audio · {((FFT_SIZE / inputRate) * 1000).toFixed(2)} ms FFT window
          </span>
        </footer>
      </main>
    </div>
  );
}
