import {defaultLiveDoppler} from "../meteor/live-doppler";
import {testSettings} from "../test-settings";
import type {NfmMonitorConfig} from "../presets/model";
import type {Settings} from "../model";
import {emptyMetrics} from "./metrics";
import type {ReceiverState} from "./useReceiverState";
import type {PlotState} from "./usePlotState";
import type {DecoderState} from "./useDecoderState";
import type {P25State} from "./useP25State";

export interface ReceptionActions {
  start: (
    kind: "live" | "test",
    override?: Settings,
    monitor?: NfmMonitorConfig | null
  ) => Promise<boolean>;
  stop: () => Promise<void>;
  toggleAudio: () => Promise<void>;
}

export const createReception = (
  hardware: ReceiverState,
  plotState: PlotState,
  signals: DecoderState,
  p25: P25State
): ReceptionActions => {
  const {
    busy,
    setError,
    setBusy,
    setReplayView,
    fft,
    settingsRef,
    rfDraft,
    radio,
    sourceOptions,
    testSpeed,
    setSettings,
    setRfDraft,
    receiver,
    setSource,
    audio,
    setPlaying,
    playing,
    setAudioBusy
  } = hardware;
  const {setFrozen, multiplex} = plotState;
  const {
    resetMeteor,
    setMetrics,
    setWwv,
    setGps,
    setGoes,
    setDmr,
    setAis,
    lastWwv,
    setWwvOrigin,
    pendingRds,
    setRds,
    setRdsTest,
    adsbQueue,
    setSameSession,
    nfmPending,
    nfmStatus,
    setNfmFeed,
    setNfmTest,
    rtlLatest,
    rtlPending,
    setRtlStatus,
    setRtlTest,
    ookLatest,
    ookPending,
    setOokStatus,
    setOokTest,
    setAppliedMonitor,
    flushRtl,
    setOokCaptures
  } = signals;
  const {
    autoCenterTiming,
    controlSearch,
    setControlSearchMessage,
    p25Pending,
    p25Timing,
    p25Status,
    setP25Feed,
    setP25Generation,
    setP25Test
  } = p25;
  const start = async (
    kind: "live" | "test",
    override?: Settings,
    monitor: NfmMonitorConfig | null = null
  ): Promise<boolean> => {
    if (busy) {
      return false;
    }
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
    signals.setNxdn(null);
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
    setP25Feed({status: null, events: []});
    setP25Generation((n) => n + 1);
    setP25Test(kind === "test");
    nfmPending.current = [];
    nfmStatus.current = null;
    setNfmFeed({status: null, events: []});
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
            ppm: Number(rfDraft.ppm)
          }
        : settingsRef.current);
    if (current.decoder === "meteor") {
      current = {...current, meteor: defaultLiveDoppler(current.meteor)};
    }
    const s = kind === "test" && !override ? testSettings(current) : current;
    try {
      // connect() invokes the USB chooser before its first await.
      const starting =
        kind === "live"
          ? radio.connect(s, monitor, sourceOptions)
          : (radio.setTestSpeed(s.decoder === "wwv" ? testSpeed : 1),
            radio.test(s, monitor));
      const connected = await starting;
      const applied = connected ?? s;
      setSettings(applied);
      if (kind === "live") {
        setRfDraft({
          gain: applied.gain ?? receiver.gain.min,
          auto: applied.gain === null,
          ppm: String(applied.ppm)
        });
      }
      setSource(kind);
      setAppliedMonitor(monitor);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    audio.pause();
    setPlaying(false);
    await radio.stop();
    flushRtl();
    if (ookLatest.current) {
      setOokStatus(ookLatest.current);
    }
    if (ookPending.current.length) {
      const captures = ookPending.current.splice(0);
      setOokCaptures((old) => [...old, ...captures].slice(-100));
    }
    setSource("idle");
    setAppliedMonitor(null);
    setBusy(false);
  };
  const toggleAudio = async () => {
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    setAudioBusy(true);
    try {
      await audio.start();
      setPlaying(true);
    } catch (e) {
      setError(
        `Audio could not start: ${e instanceof Error ? e.message : String(e)}`
      );
    } finally {
      setAudioBusy(false);
    }
  };

  return {start, stop, toggleAudio};
};
