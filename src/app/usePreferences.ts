import {useEffect} from "react";
import {plotSettingsKey} from "../plot-settings";
import {controlMHz, PROFILE_KEY} from "../p25/profiles";
import {mhz} from "./frequency-format";
import type {ReceiverState} from "./useReceiverState";
import type {PlotState} from "./usePlotState";
import type {P25State} from "./useP25State";

export const usePreferences = (
  hardware: ReceiverState,
  plotState: PlotState,
  p25: P25State
): void => {
  const {
    radio,
    fft,
    findLock,
    temporaryTuning,
    settings,
    setCenterInput,
    setChannelInput
  } = hardware;
  const {
    plots,
    multiplex,
    multiplexEnabled,
    spectrumDisplayed,
    spectrumVisible
  } = plotState;
  const {profiles, setProfileSaveFailed} = p25;
  useEffect(() => {
    radio.setPlotSettings(plots);
    try {
      localStorage.setItem(plotSettingsKey, JSON.stringify(plots));
    } catch {
      /* Keep live controls available without browser storage. */
    }
  }, [plots]);
  useEffect(() => {
    multiplex.current = null;
    radio.setWfmMultiplex(multiplexEnabled);
  }, [multiplexEnabled]);
  useEffect(() => {
    fft.current = null;
    radio.setSpectrumEnabled(spectrumDisplayed);
    try {
      localStorage.setItem("spectrum-show-rf-plots", String(spectrumVisible));
    } catch {
      /* Display preferences are optional when storage is unavailable. */
    }
  }, [spectrumVisible, spectrumDisplayed]);
  useEffect(() => {
    if (findLock.current || temporaryTuning.current) {
      return;
    }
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
  useEffect(() => {
    setCenterInput(mhz(settings.center));
    setChannelInput(
      settings.decoder === "p25" || settings.decoder === "nxdn"
        ? controlMHz(settings.channel)
        : mhz(settings.channel)
    );
  }, [settings.center, settings.channel, settings.decoder]);
};
