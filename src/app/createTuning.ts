import {defaultLiveDoppler} from "../meteor/live-doppler";
import type {NfmMonitorConfig} from "../presets/model";
import type {P25Config} from "../p25/model";
import {newSite, saveSite, siteFor, validControl} from "../p25/profiles";
import {controlProposal} from "../p25/control-search";
import {decoders, validateSettings, type Settings} from "../model";
import {validateSourceDecoder} from "../sources/model";
import type {ReceiverState} from "./useReceiverState";
import type {P25State} from "./useP25State";
import type {DecoderState} from "./useDecoderState";
import type {PlotState} from "./usePlotState";

export interface TuningActions {
  tuneP25: (channel: number, site?: P25Config) => Promise<boolean>;
  apply: (
    next: Settings,
    monitor?: NfmMonitorConfig | null,
    automaticControl?: boolean,
    importedSite?: P25Config,
    temporary?: boolean
  ) => Promise<boolean>;
  zoom: (factor: number) => void;
  selectChannel: (channel: number) => void;
}

export const createTuning = (
  hardware: ReceiverState,
  p25: P25State,
  signals: DecoderState,
  plotState: PlotState
): TuningActions => {
  const {
    settings,
    receiverBusy,
    findLock,
    source,
    receiver,
    setReplayView,
    active,
    settingsRef,
    setError,
    setBusy,
    radio,
    audio,
    testSpeed,
    setPlaying,
    fft,
    setSettings,
    replayView,
    busy
  } = hardware;
  const {
    controlSearch,
    setControlSearchMessage,
    autoCenterTiming,
    p25Pending,
    p25Timing,
    p25Status,
    setP25Feed,
    setP25Generation,
    setP25Test,
    profiles,
    p25Config,
    setProfiles
  } = p25;
  const {
    resetMeteor,
    setMetrics,
    pendingRds,
    setRds,
    setWwv,
    setGps,
    setGoes,
    setDmr,
    lastWwv,
    setWwvOrigin,
    nfmPending,
    nfmStatus,
    setNfmFeed,
    setAppliedMonitor,
    setNfmTest,
    rtlLatest,
    rtlPending,
    setRtlStatus,
    setRtlTest,
    ookLatest,
    ookPending,
    setOokStatus,
    setOokTest
  } = signals;
  const {multiplex} = plotState;
  const tuneP25 = (channel: number, site?: P25Config) => {
    return apply({...settings, channel}, null, false, site);
  };
  async function apply(
    next: Settings,
    monitor: NfmMonitorConfig | null = null,
    automaticControl = false,
    importedSite?: P25Config,
    temporary = false
  ): Promise<boolean> {
    if (receiverBusy || findLock.current) {
      return false;
    }
    if (!automaticControl) {
      controlSearch.current.reset();
      setControlSearchMessage("");
    }
    try {
      if (source === "replay") {
        throw Error(
          "Stop replay before changing receiver or decoder settings."
        );
      }
      if (next.decoder === "nxdn" || next.decoder === "dmr") {
        next = {...next, channel: Math.round(next.channel)};
      }
      if (next.decoder === "p25") {
        const channel = Math.round(next.channel);
        if (!validControl(channel)) {
          throw Error("Enter a P25 control frequency from 24 to 1766 MHz.");
        }
        next = {...next, channel};
        if (
          !temporary &&
          !automaticControl &&
          (channel !== settings.channel || settings.decoder !== "p25")
        ) {
          const proposal = controlProposal(
            {
              ...next,
              channel:
                settings.decoder === "p25" ? settings.channel : next.center
            },
            channel,
            receiver
          );
          if (proposal) {
            next = {...next, ...proposal};
          } else if (source !== "live") {
            next.center = Math.max(24e6, channel - 675000);
          }
        }
      }
      if (!temporary && next.decoder === "meteor") {
        next = {...next, meteor: defaultLiveDoppler(next.meteor)};
      }
      validateSettings(next);
      if (source === "live") {
        validateSourceDecoder(next, receiver);
      }
      setReplayView(null);
      resetMeteor();
      if (active && settingsRef.current.decoder === "p25") {
        autoCenterTiming.current.defer(performance.now());
      }
      setError("");
      setBusy(true);
      if (active) {
        await radio.update(next, monitor);
      }
      audio.clear();
      setMetrics((m) => ({...m, stereo: false}));
      multiplex.current = null;
      pendingRds.current = null;
      setRds(null);
      setWwv(null);
      setGps(null);
      setGoes(null);
      setDmr(null);
      signals.setNxdn(null);
      lastWwv.current = null;
      setWwvOrigin(source === "idle" ? null : source);
      p25Pending.current = [];
      p25Timing.current = [];
      p25Status.current = null;
      setP25Feed({status: null, events: []});
      setP25Generation((n) => n + 1);
      setP25Test(source === "test");
      nfmPending.current = [];
      nfmStatus.current = null;
      setNfmFeed({status: null, events: []});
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
      radio.setTestSpeed(next.decoder === "wwv" ? testSpeed : 1);
      if (
        !temporary &&
        (!decoders
          .find((d) => d.id === next.decoder)
          ?.outputs.includes("audio") ||
          (source === "test" && next.decoder === "wwv" && testSpeed > 1))
      ) {
        audio.pause();
        setPlaying(false);
      }
      if (next.center !== settingsRef.current.center) {
        fft.current = null;
      }
      if (!temporary && next.decoder === "p25") {
        const {channel} = next;
        // Failover uses the current site's broadcast alternates. A manual
        // retune to an unfamiliar control starts with an empty profile.
        const target =
          importedSite ??
          siteFor(profiles.sites, channel) ??
          (automaticControl
            ? {...p25Config, controls: [...p25Config.controls, channel]}
            : newSite(channel));
        setProfiles((previous) => ({
          ...(importedSite || automaticControl
            ? saveSite(previous, target)
            : previous),
          lastControl: channel
        }));
        next = {...next, p25AutoCenter: target.autoCenter !== false};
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
  const zoom = (factor: number) =>
    setSettings((s) => ({
      ...s,
      span: Math.round(
        Math.max(
          25000,
          Math.min(
            replayView?.sampleRate ?? s.sampleRate,
            Math.min(s.span, replayView?.sampleRate ?? s.sampleRate) * factor
          )
        )
      )
    }));
  const selectChannel = (channel: number) => {
    if (["gps", "ais", "goes"].includes(settingsRef.current.decoder)) {
      return;
    }
    if (!busy) {
      void apply({...settingsRef.current, channel});
    }
  };

  return {tuneP25, apply, zoom, selectChannel};
};
