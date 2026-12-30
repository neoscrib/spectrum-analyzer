import {type PlotSettings, loadPlots} from "../plot-settings";
import {useRef, useState} from "react";

import {usePhoneLayout} from "../components/usePhoneLayout";
import type {MultiplexSpectrum} from "../types";
import type {ReceiverState} from "./useReceiverState";

export interface PlotState {
  phoneLayout: boolean;
  receiverOpen: boolean;
  setReceiverOpen: React.Dispatch<React.SetStateAction<boolean>>;
  spectrumOpen: boolean;
  setSpectrumOpen: React.Dispatch<React.SetStateAction<boolean>>;
  frozen: boolean;
  setFrozen: React.Dispatch<React.SetStateAction<boolean>>;
  spectrumVisible: boolean;
  setSpectrumVisible: React.Dispatch<React.SetStateAction<boolean>>;
  spectrumDisplayed: boolean;
  spectrumVisibleRef: React.RefObject<boolean>;
  peakHold: boolean;
  setPeakHold: React.Dispatch<React.SetStateAction<boolean>>;
  plots: PlotSettings;
  setPlots: React.Dispatch<React.SetStateAction<PlotSettings>>;
  floor: number;
  setFloor: React.Dispatch<React.SetStateAction<number>>;
  multiplexOpen: boolean;
  setMultiplexOpen: React.Dispatch<React.SetStateAction<boolean>>;
  multiplexEnabled: boolean;
  multiplexVisible: React.RefObject<boolean>;
  multiplex: React.RefObject<MultiplexSpectrum | null>;
}

export const usePlotState = (hardware: ReceiverState): PlotState => {
  const {settings} = hardware;
  const phoneLayout = usePhoneLayout();
  const [receiverOpen, setReceiverOpen] = useState(true);
  const [spectrumOpen, setSpectrumOpen] = useState(true);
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

  return {
    phoneLayout,
    receiverOpen,
    setReceiverOpen,
    spectrumOpen,
    setSpectrumOpen,
    frozen,
    setFrozen,
    spectrumVisible,
    setSpectrumVisible,
    spectrumDisplayed,
    spectrumVisibleRef,
    peakHold,
    setPeakHold,
    plots,
    setPlots,
    floor,
    setFloor,
    multiplexOpen,
    setMultiplexOpen,
    multiplexEnabled,
    multiplexVisible,
    multiplex
  };
};
