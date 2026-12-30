import {ChevronDown, Headphones, Square, Volume2, Play} from "lucide-react";
import {decoders} from "../model";
import {useAnalyzer} from "./useAnalyzer";

export const AudioControls: React.FC = () => {
  const {
    hardware: {
      active,
      settings,
      radio,
      setSettings,
      audioBusy,
      playing,
      source,
      testSpeed,
      busy,
      volume,
      setVolume,
      audio
    },
    signals: {metrics, dmr, nxdn},
    reception: {toggleAudio}
  } = useAnalyzer();
  if (
    !decoders.find((d) => d.id === settings.decoder)?.outputs.includes("audio")
  ) {
    return null;
  }
  const audioOutput = () => {
    if (!active) {
      return "Receiver idle";
    }
    if (settings.decoder === "dmr") {
      return "AMBE+2 · packets · fleet";
    }
    if (settings.decoder === "nxdn") {
      return "NXDN48 · AMBE+2";
    }
    if (settings.decoder === "nfm") {
      return "Mono · narrowband FM";
    }
    if (settings.decoder === "p25") {
      return "P25 · IMBE / AMBE+2";
    }
    if (settings.decoder === "wwv") {
      return "Mono · AM voice + time code";
    }
    if (settings.decoder === "am") {
      return "Mono · AM envelope";
    }
    if (!settings.stereo) {
      return "Mono · forced";
    }
    if (metrics.stereo) {
      return "Stereo · pilot locked";
    }
    return "Mono · awaiting stereo pilot";
  };
  const audioAction = () => {
    if (audioBusy) {
      return "Starting audio…";
    }
    if (playing) {
      return "Pause audio";
    }
    return "Play audio";
  };
  const audioHint = () => {
    if (settings.decoder === "nxdn") {
      return "Use Now Playing to mix NXDN channels";
    }
    if (settings.decoder === "dmr") {
      return "Use Now Playing to mix DMR slots";
    }
    if (source === "test" && settings.decoder === "wwv" && testSpeed > 1) {
      return "Switch the WWV test to 1× to hear audio";
    }
    if (playing) {
      return `48 kHz PCM · ${metrics.stereo ? "stereo" : "mono"} · ${source === "test" ? "generated test tones" : settings.decoder.toUpperCase()}`;
    }
    return "Audio starts only when you press play";
  };

  return (
    <section className="audio-section" aria-label="Audio output">
      <div className="audio-heading">
        <Headphones size={18} aria-hidden />
        <div
          className={
            active && metrics.stereo ? "stereo-status locked" : "stereo-status"
          }
        >
          <h2>Audio output</h2>
          <strong role="status">{audioOutput()}</strong>
        </div>
      </div>
      <div className="audio-body">
        <button
          className={`button ${playing ? "audio-playing" : "audio-button"}`}
          onClick={() => void toggleAudio()}
          disabled={
            !active ||
            busy ||
            audioBusy ||
            (settings.decoder === "nxdn" &&
              source === "replay" &&
              !!nxdn?.fast) ||
            (settings.decoder === "dmr" &&
              source === "replay" &&
              !!dmr?.fast) ||
            (source === "test" && settings.decoder === "wwv" && testSpeed > 1)
          }
        >
          {playing ? (
            <Square size={14} fill="currentColor" />
          ) : (
            <Play size={15} />
          )}
          {audioAction()}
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
              audio.setVolume(v / 100);
            }}
          />
          <span>{volume}%</span>
        </div>
        {settings.decoder === "wfm" && (
          <div className="mode-field">
            <label className="field-label" htmlFor="audio-mode">
              Audio mode
            </label>
            <div className="select-wrap full">
              <select
                id="audio-mode"
                disabled={busy || source === "replay"}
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
        {settings.decoder !== "wfm" && (
          <span className="audio-caption">{audioHint()}</span>
        )}
      </div>
    </section>
  );
};
