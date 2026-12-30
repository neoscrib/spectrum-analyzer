import type {Asset} from "../library/db";
import type {MeteorBiasCommand} from "../meteor/bias";
import type {MeteorReplayRequest} from "../components/MeteorPanel";
import type {IqReplayRequest} from "../recording/replay";
import {defaultNxdn} from "../nxdn/model";
import {validateSettings} from "../model";
import {emptyMetrics} from "./metrics";
import type {ReceiverState} from "./useReceiverState";
import type {DecoderState} from "./useDecoderState";
import type {PlotState} from "./usePlotState";
import type {WorkspaceState} from "./useWorkspace";

export interface ReplayActions {
  meteorBiasControl: (command: MeteorBiasCommand) => void;
  startMeteorReplay: (
    request: MeteorReplayRequest,
    fromLibrary?: boolean
  ) => Promise<void>;
  startIqReplay: (
    request: IqReplayRequest,
    fromLibrary?: boolean
  ) => Promise<void>;
  replayAsset: (item: Asset, spectrum: boolean) => Promise<void>;
}

export const createReplay = (
  hardware: ReceiverState,
  signals: DecoderState,
  plotState: PlotState,
  workspace: WorkspaceState
): ReplayActions => {
  const {
    source,
    setSettings,
    radio,
    busy,
    active,
    setBusy,
    setError,
    setReplay,
    fft,
    audio,
    setPlaying,
    setReplayView,
    setSource,
    recordLocked,
    settings
  } = hardware;
  const {
    resetMeteor,
    setMetrics,
    pendingRds,
    setRds,
    setGps,
    setGoes,
    setDmr,
    setAis,
    adsbQueue,
    setSameSession
  } = signals;
  const {setFrozen} = plotState;
  const {replayFiles, setLibraryId, setNotesOpen} = workspace;
  const meteorBiasControl = (command: MeteorBiasCommand) => {
    if (source !== "replay") {
      if (command.action === "apply") {
        setSettings((s) => ({
          ...s,
          meteor: {...s.meteor, frequencyBiasHz: command.biasHz}
        }));
      }
      if (command.action === "auto") {
        setSettings((s) => ({
          ...s,
          meteor: {...s.meteor, autoBias: command.enabled}
        }));
      }
    }
    radio.setMeteorBias(command);
  };
  const startMeteorReplay = async (
    request: MeteorReplayRequest,
    fromLibrary = false
  ) => {
    if (busy || active) {
      return;
    }
    setBusy(true);
    setError("");
    resetMeteor();
    setReplay(null);
    fft.current = null;
    setMetrics(emptyMetrics);
    audio.pause();
    audio.clear();
    setPlaying(false);
    setFrozen(false);
    try {
      await radio.replay(
        request.file,
        request.source,
        request.settings,
        request.options
      );
      if (fromLibrary) {
        setSettings(request.settings);
      }
      setReplayView({
        settings: request.settings,
        sampleRate: request.source.sampleRate
      });
      setSource("replay");
    } catch (e) {
      if (fromLibrary) {
        throw e;
      }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const startIqReplay = async (
    request: IqReplayRequest,
    fromLibrary = false
  ) => {
    if (busy || active) {
      return;
    }
    setBusy(true);
    setError("");
    audio.pause();
    setPlaying(false);
    setMetrics(emptyMetrics);
    fft.current = null;
    pendingRds.current = null;
    setRds(null);
    setGps(null);
    setGoes(null);
    setDmr(null);
    signals.setNxdn(null);
    setAis(null);
    adsbQueue.current = [];
    setSameSession((s) => s + 1);
    setReplay(null);
    try {
      validateSettings(request.settings);
      await radio.replay(request.file, request.source, request.settings, {
        startSeconds: 0,
        durationSeconds: null,
        frequencyOffsetHz: 0,
        autoBias: false,
        fast: request.fast ?? false
      });
      // A recording can have its own RF center, rate and channel plan.
      // File-specific channels must not overwrite the operator's saved plan.
      if (request.settings.decoder === "nxdn") {
        if (settings.decoder !== "nxdn") {
          setSettings({
            ...request.settings,
            nxdn: settings.nxdn ?? defaultNxdn
          });
        }
      } else if (request.settings.decoder === "dmr") {
        if (settings.decoder !== "dmr") {
          setSettings({...request.settings, dmr: settings.dmr});
        }
      } else if (
        fromLibrary ||
        !["goes", "gps"].includes(request.settings.decoder)
      ) {
        setSettings(request.settings);
      }
      setReplayView({
        settings: request.settings,
        sampleRate: request.source.sampleRate
      });
      setSource("replay");
      setFrozen(false);
    } catch (error) {
      if (fromLibrary) {
        throw error;
      }
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const replayAsset = async (item: Asset, spectrum: boolean) => {
    if (busy || active || recordLocked) {
      throw Error("Stop the current source before replaying.");
    }
    const {prepareReplay} = await import("../library/replay");
    const request = await prepareReplay(item, settings, spectrum);
    if (request.options) {
      await startMeteorReplay(request, true);
    } else {
      await startIqReplay(request, true);
    }
    replayFiles.update({
      file: request.file,
      metadata: request.metadata,
      format: request.source.format,
      rate: String(request.source.sampleRate),
      fast: false
    });
    setLibraryId(undefined);
    setNotesOpen(false);
  };

  return {meteorBiasControl, startMeteorReplay, startIqReplay, replayAsset};
};
