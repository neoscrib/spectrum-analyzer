import {Summary} from "./Summary";
import type {Settings} from "../model";
import type {MeteorOptions, IqFormat} from "../meteor/model";
import type {useMeteorReplay} from "./useMeteorReplay";
import {DEFAULT_REPLAY} from "../meteor/replay";
import type {ReplayState} from "../radio";
import {MeteorReplayOptions} from "./MeteorReplayOptions";

interface IMeteorReplayProps {
  controls: ReturnType<typeof useMeteorReplay>;
  settings: Settings;
  replay: ReplayState | null;
  busy: boolean;
  source: string;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setDraft: React.Dispatch<React.SetStateAction<MeteorOptions>>;
}
export const MeteorReplay: React.FC<IMeteorReplayProps> = ({
  controls,
  replay,
  busy,
  source,
  setError,
  setDraft,
  settings
}) => {
  const {
    preparing,
    setFile,
    metadataInput,
    loadMetadata,
    format,
    setFormat,
    rate,
    setRate,
    center,
    setCenter,
    frequency,
    setFrequency,
    options,
    setOptions,
    setExpectedBytes,
    file,
    startReplay
  } = controls;
  const replayStatus = () => {
    if (replay?.phase === "complete") {
      return "Replay complete";
    }
    if (replay?.phase === "playing") {
      return "Replaying";
    }
    return "Replay stopped";
  };

  return (
    <details className="meteor-replay">
      <Summary>Replay recorded I/Q</Summary>
      <fieldset
        disabled={busy || preparing || source !== "idle"}
        className="meteor-form"
      >
        <label className="meteor-wide">
          IQ recording
          <input
            aria-label="Meteor IQ recording"
            type="file"
            accept=".cu8,.cs16,.cf32,.wav,.raw,.iq,.sigmf-data"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError("");
            }}
          />
        </label>
        <label className="meteor-wide">
          Capture or recovery metadata (optional)
          <input
            ref={metadataInput}
            aria-label="Meteor replay metadata"
            type="file"
            accept=".json,.sigmf-meta"
            onChange={(e) => void loadMetadata(e.target.files?.[0])}
          />
        </label>
        <label>
          Raw IQ format
          <select
            aria-label="Meteor replay format"
            value={format}
            onChange={(e) => setFormat(e.target.value as IqFormat)}
          >
            <option value="cu8">CU8 · unsigned 8-bit</option>
            <option value="cs16">CS16 · little-endian signed 16-bit</option>
            <option value="cf32">CF32 · little-endian float32</option>
          </select>
        </label>
        <label>
          Raw sample rate (samples/s)
          <input
            aria-label="Meteor replay sample rate"
            type="number"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
          />
        </label>
        <label>
          Recorded center (MHz)
          <input
            aria-label="Meteor recorded center"
            type="number"
            step="0.000001"
            value={center}
            onChange={(e) => setCenter(e.target.value)}
          />
        </label>
        <label>
          Downlink (MHz)
          <input
            aria-label="Meteor recorded downlink"
            type="number"
            step="0.000001"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
          />
        </label>
        <MeteorReplayOptions options={options} setOptions={setOptions} />
        <label className="checkbox-label">
          <input
            aria-label="Automatically adjust replay bias"
            type="checkbox"
            checked={options.autoBias ?? true}
            onChange={(e) =>
              setOptions((o) => ({...o, autoBias: e.target.checked}))
            }
          />
          Continuously estimate and correct replay bias
        </label>
        <button
          className="button meteor-wide"
          onClick={() => {
            setExpectedBytes(undefined);
            setOptions({...DEFAULT_REPLAY});
            setRate(2400000);
            setFormat("cu8");
            setDraft(settings.meteor);
            setCenter(String(settings.center / 1e6));
            setFrequency(String(settings.channel / 1e6));
            setError("");
            if (metadataInput.current) {
              metadataInput.current.value = "";
            }
          }}
        >
          Reset replay controls
        </button>
        <button
          className="button meteor-wide"
          disabled={!file}
          onClick={() => void startReplay()}
        >
          {preparing ? "Preparing replay…" : "Replay Meteor IQ"}
        </button>
      </fieldset>
      <p className="caption">
        Streams locally through the same decoder at the file’s actual sample
        rate. WAV headers supply rate and format. Replay uses transmission
        settings above and its own frequency/reacquisition settings. Original
        capture time drives recorded Doppler, independent of replay speed. Live
        tuning is preserved.
      </p>
      {replay && (
        <p role="status" data-testid="meteor-replay-status">
          {replayStatus()} · {replay.name} · {replay.seconds.toFixed(2)} s ·{" "}
          {((replay.bytes / replay.total) * 100).toFixed(1)}%
        </p>
      )}
    </details>
  );
};
