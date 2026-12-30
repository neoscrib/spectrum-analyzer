import {Headphones, Square, Volume2} from "lucide-react";
import {decoders} from "../model";
import {useAnalyzer} from "./useAnalyzer";

export const AudioControls: React.FC = () => {
  const {
    hardware: {
      active,
      settings,
      audioBusy,
      playing,
      source,
      testSpeed,
      busy,
      volume,
      setVolume,
      audio
    },
    signals: {metrics, dmr},
    reception: {toggleAudio}
  } = useAnalyzer();
  const audioOutput = () => {
    if (!active || settings.decoder === "none") {
      return "—";
    }
    if (settings.decoder === "dmr") {
      return "AMBE+2 · packets · fleet";
    }
    if (settings.decoder === "ais") {
      return "Vessels · AIS 1 / AIS 2";
    }
    if (settings.decoder === "gps") {
      return "GPS observations · navigation / position";
    }
    if (settings.decoder === "adsb") {
      return "Aircraft · Mode S / ADS-B";
    }
    if (settings.decoder === "meteor") {
      return "Satellite images · LRPT";
    }
    if (settings.decoder === "rtl433") {
      return "Device messages · JSON";
    }
    if (settings.decoder === "ook") {
      return "Pulse timings + interpreted data";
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
    if (settings.decoder === "goes") {
      return "HRIT imagery · EMWIN files";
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
    if (settings.decoder === "dmr") {
      return "Use Now Playing to mix DMR slots";
    }
    if (settings.decoder === "ais") {
      return "Vessel decoder · inspect AIS positions and raw messages";
    }
    if (settings.decoder === "gps") {
      return "GPS decoder · inspect RF observations, navigation and position";
    }
    if (settings.decoder === "adsb") {
      return "Aircraft decoder · inspect the aircraft map and raw frames";
    }
    if (settings.decoder === "meteor") {
      return "Image decoder · inspect satellite channels below the spectrum";
    }
    if (settings.decoder === "rtl433") {
      return "Data decoder · inspect device messages below the spectrum";
    }
    if (settings.decoder === "ook") {
      return "Data decoder · inspect captured bursts below the spectrum";
    }
    if (settings.decoder === "goes") {
      return "Image and data decoder · inspect received products below the spectrum";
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
    <div className="audio-section">
      <div
        className={`stereo-status ${active && metrics.stereo ? "locked" : ""}`}
        role="status"
      >
        <span>Output</span>
        <strong>{audioOutput()}</strong>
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
          (source === "test" && settings.decoder === "wwv" && testSpeed > 1)
        }
      >
        {playing ? (
          <Square size={14} fill="currentColor" />
        ) : (
          <Headphones size={17} />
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
      <span className="audio-caption">{audioHint()}</span>
    </div>
  );
};
