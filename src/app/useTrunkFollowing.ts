import {captureCenter, downlink, nextTune} from "../dmr/capacity";
import type {DmrBatch} from "../dmr/model";
import {useEffect, useRef} from "react";
import {controlMHz, siteFor, MAX_CONTROLS} from "../p25/profiles";
import {chooseP25Center} from "../p25/auto-center";
import {listens} from "../p25/model";
import {audibleTalkgroup} from "../p25/audio";
import type {P25State} from "./useP25State";
import type {ReceiverState} from "./useReceiverState";
import type {DecoderState} from "./useDecoderState";
import type {SpeechState} from "./useSpeech";
import type {TuningActions} from "./createTuning";

export const useTrunkFollowing = (
  p25: P25State,
  hardware: ReceiverState,
  signals: DecoderState,
  speech: SpeechState,
  tuning: TuningActions
): void => {
  const {
    p25Config,
    p25Mix,
    p25Feed,
    p25ReceivedAt,
    autoCenterTiming,
    controlSearch,
    profiles,
    primary,
    setControlSearchMessage
  } = p25;
  const {
    radio,
    audio,
    settings,
    source,
    busy,
    recordLocked,
    recordIntent,
    findLock,
    receiver,
    setBusy,
    fft,
    setSettings,
    setError,
    active,
    playing
  } = hardware;
  const {dmr} = signals;
  const {dmrControls} = speech;
  const {apply} = tuning;
  // Alias text edits do not reset control synchronization or flush audio.
  const p25ListenKey = JSON.stringify([
    p25Config.defaultListen,
    p25Config.maxVoices,
    p25Config.rules.map((r) => [r.id, r.max, r.listen])
  ]);
  useEffect(() => {
    radio.setP25Policy(p25Config);
    audio.setP25Policy(p25Config);
  }, [p25ListenKey]);
  useEffect(() => {
    audio.setP25Mix(p25Mix);
  }, [p25Mix]);
  const dmrPlan = settings.dmr.capacity;
  const lastDmrHop = useRef<DmrBatch | null>(null);
  useEffect(() => {
    if (
      !dmr ||
      dmr === lastDmrHop.current ||
      !dmrPlan?.enabled ||
      settings.decoder !== "dmr" ||
      source !== "live" ||
      busy ||
      recordLocked ||
      recordIntent.current ||
      findLock.current ||
      dmr.frequency !== settings.channel ||
      dmr.capacity?.center !== settings.center
    ) {
      return;
    }
    const hop = nextTune(dmrPlan, dmr, dmrControls.current);
    if (!hop) {
      return;
    }
    const rest = dmr.capacity.rest;
    const center = captureCenter(
      dmrPlan,
      hop.hz,
      rest && downlink(dmrPlan, rest),
      receiver
    );
    if (center === undefined) {
      return;
    }
    lastDmrHop.current = dmr;
    setBusy(true);
    void radio
      .recenterDmr(center, hop.hz)
      .then(() => {
        audio.clear();
        fft.current = null;
        setSettings((previous) => ({...previous, center, channel: hop.hz}));
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  }, [
    dmr,
    dmrPlan,
    settings.decoder,
    settings.center,
    settings.channel,
    source,
    busy,
    recordLocked,
    receiver
  ]);
  useEffect(() => {
    const now = performance.now();
    const status = p25Feed.status;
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
            audibleTalkgroup(c.talkgroup, p25Mix)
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
      protectedCalls.map((c) => c.frequency)
    );
    const center = autoCenterTiming.current.observe(proposal, now);
    if (center === null) {
      return;
    }
    setBusy(true);
    void radio
      .recenterP25(center)
      .then(() => {
        audio.clear();
        fft.current = null;
        setSettings((previous) => ({...previous, center}));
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
    p25Mix
  ]);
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
      }
    });
    if (!enabled || !active || settings.decoder !== "p25") {
      setControlSearchMessage("");
      return;
    }
    if (status?.controlLocked && now - p25ReceivedAt.current < 1200) {
      setControlSearchMessage(
        `Control locked on ${controlMHz(settings.channel)} MHz`
      );
    } else if (!proposal && !busy && !recordLocked) {
      setControlSearchMessage(
        "Waiting for valid control data · checking learned and saved controls after the 5-second grace period"
      );
    }
    if (!proposal) {
      return;
    }
    setControlSearchMessage(
      `Control lock lost · trying ${controlMHz(proposal.channel)} MHz`
    );
    void apply({...settings, ...proposal}, null, true);
  }, [
    p25Feed.status,
    p25Config.autoControl,
    p25Config.controls,
    active,
    source,
    busy,
    recordLocked,
    settings,
    receiver
  ]);
};
