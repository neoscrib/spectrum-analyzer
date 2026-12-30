import {ChartArea} from "lucide-react";
import {Spectrum} from "../components/Spectrum";
import {PlotRefresh} from "../components/PlotRefresh";
import {CollapsibleSection} from "../components/CollapsibleSection";
import {FFT_SIZE} from "../model";
import {SpectrumTuning} from "./SpectrumTuning";
import {useAnalyzer} from "./useAnalyzer";

export const RfPlot: React.FC = () => {
  const {
    plotState: {
      frozen,
      setSpectrumOpen,
      setFrozen,
      spectrumVisible,
      setSpectrumVisible,
      spectrumDisplayed,
      floor,
      peakHold,
      setPeakHold,
      setFloor,
      plots,
      setPlots
    },
    hardware: {active, source, settings, testSpeed, fft, findCandidates},
    display: {inputRate, displaySettings},
    signals: {metrics},
    tuning: {selectChannel}
  } = useAnalyzer();
  const spectrumStatus = () => {
    if (frozen) {
      return "View frozen · reception continues";
    }
    if (active) {
      if (source === "replay") {
        return `Recorded I/Q · ${(inputRate / 1e6).toFixed(4)} MSPS`;
      }
      if (source === "test") {
        if (settings.decoder === "nxdn") {
          return "Generated NXDN48 IQ · test tones";
        }
        if (settings.decoder === "dmr") {
          return "Generated DMR IQ · voice tones and fleet";
        }
        if (settings.decoder === "ais") {
          return "Generated AIS IQ · demonstration vessels";
        }
        if (settings.decoder === "gps") {
          return "Generated GPS IQ · PRN 1 acquisition test, no position data";
        }
        if (settings.decoder === "adsb") {
          return "Generated ADS-B IQ · synthetic aircraft";
        }
        if (settings.decoder === "meteor") {
          return "Generated noise · acquisition test, no satellite imagery";
        }
        if (settings.decoder === "wwv") {
          return `Synthetic WWV IQ · ${testSpeed}×`;
        }
        if (settings.decoder === "rtl433") {
          return "Generated rtl_433 IQ · OOK + FSK devices";
        }
        if (settings.decoder === "ook") {
          return "Generated OOK / ASK IQ · PWM test payload A6";
        }
        if (settings.decoder === "nfm") {
          return "Generated NFM IQ · scheduled FRS test calls";
        }
        if (settings.decoder === "p25") {
          return "Generated P25 IQ · test vocoder data";
        }
        if (settings.decoder === "am") {
          return "Synthetic AM IQ · 1 kHz tone + adjacent station";
        }
        if (settings.decoder === "goes") {
          return "Generated GOES IQ · simulated image and bulletin";
        }
        return "Synthetic IQ · L 1 kHz / R 2 kHz";
      }
      return "Live IQ stream";
    }
    if (metrics.samples) {
      return "Stopped · last received spectrum";
    }
    return "Waiting for receiver";
  };
  const spectrumHint = () => {
    if (settings.decoder === "nxdn") {
      return "NXDN48 · 6.25 kHz";
    }
    if (settings.decoder === "dmr") {
      return "DMR · both slots";
    }
    if (settings.decoder === "ais") {
      return "AIS 1 · 161.975 MHz / AIS 2 · 162.025 MHz";
    }
    if (settings.decoder === "gps") {
      if (settings.gps.signal === "l2c") {
        return "GPS L2C · fixed 1227.600 MHz";
      }
      return "GPS L1 · fixed 1575.420 MHz";
    }
    if (settings.decoder === "goes") {
      return "GOES HRIT · fixed 1694.1 MHz";
    }
    if (settings.decoder === "none") {
      return "Select a decoder to tune a channel";
    }
    return "Click spectrum to tune decoder";
  };

  return (
    <CollapsibleSection
      title="Spectrum & waterfall"
      aria-label="Spectrum analyzer"
      className="spectrum-section analyzer"
      icon={ChartArea}
      header={
        <div className="spectrum-heading">
          <h2>Spectrum &amp; waterfall</h2>
          {spectrumDisplayed ? (
            <SpectrumTuning />
          ) : (
            <span className="chip">
              {spectrumVisible ? "Folded" : "Plots off"}
            </span>
          )}
        </div>
      }
      expanded={spectrumDisplayed}
      onExpandedChange={(open) => {
        if (open && !spectrumVisible) {
          setSpectrumVisible(true);
        }
        setSpectrumOpen(open);
        setFrozen(false);
      }}
    >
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
                {spectrumStatus()}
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
                  setPlots((p) => ({...p, spectrumFps}))
                }
              />
              <span className="spectrum-hint">{spectrumHint()}</span>
            </div>
          </>
        )}
      </div>
    </CollapsibleSection>
  );
};
