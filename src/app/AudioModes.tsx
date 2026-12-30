import {ChevronDown} from "lucide-react";
import {SquelchSelect} from "../components/SquelchSelect";
import {ToneSelect} from "../components/ToneSelect";
import {wwvFrequencies} from "../decoders";
import {useAnalyzer} from "./useAnalyzer";

export const AudioModes: React.FC = () => {
  const {
    hardware: {
      settings,
      busy,
      radio,
      setSettings,
      receiver,
      testSpeed,
      setTestSpeed,
      source,
      audio,
      setPlaying
    },
    signals: {pendingRds, setRds, appliedMonitor},
    display: {monitoredPreset},
    tuning: {apply}
  } = useAnalyzer();

  return (
    <>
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
                radio.setWfmStereo(stereo);
                setSettings((previous) => ({...previous, stereo}));
              }}
            >
              <option value="auto">Auto stereo · mono fallback</option>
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
              radio.setWfmRds(enabled);
              pendingRds.current = null;
              setRds(null);
              setSettings((previous) => ({
                ...previous,
                rds: enabled
              }));
            }}
          />
          Decode RDS/RBDS
        </label>
      )}
      {settings.decoder === "nfm" && (
        <div className="nfm-controls">
          <SquelchSelect
            value={monitoredPreset ? monitoredPreset.squelch : settings.squelch}
            onChange={(squelch) => void apply({...settings, squelch})}
            disabled={busy || !!appliedMonitor}
          />
          <label className="preset-field">
            FM deviation
            <select
              aria-label="FM deviation"
              value={monitoredPreset?.deviation ?? settings.nfmDeviation}
              disabled={busy || !!appliedMonitor}
              onChange={(e) =>
                void apply({
                  ...settings,
                  nfmDeviation: Number(e.target.value)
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
            value={monitoredPreset ? monitoredPreset.tone : settings.tone}
            onChange={(tone) => void apply({...settings, tone})}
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
          <span className="field-label">WWV carrier presets</span>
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
                    span: 150000
                  })
                }
              >
                {hz / 1e6} MHz
              </button>
            ))}
          </div>
          <p className="caption">
            25 MHz fits this tuner. Lower WWV frequencies need HF-capable
            hardware or an upconverter. The 25 MHz broadcast is experimental.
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
                radio.setTestSpeed(speed);
                if (source === "test" && speed > 1) {
                  audio.pause();
                  setPlaying(false);
                }
              }}
            >
              <option value="16">16× · time-code test, muted audio</option>
              <option value="1">1× · real-time test with audio</option>
            </select>
            <ChevronDown size={13} />
          </div>
        </div>
      )}
    </>
  );
};
