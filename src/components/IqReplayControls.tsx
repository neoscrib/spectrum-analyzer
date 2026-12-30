import {useState} from "react";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import type {IqFormat} from "../meteor/model";
import {useReplayFiles} from "../recording/useReplayFiles";
import {
  inspectIqReplay,
  replayLimits,
  type IqReplayRequest
} from "../recording/replay";

interface IIqReplayControlsProps {
  label: string;
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
  className: string;
  startLabel?: string;
  referenceTime?: () => string | undefined;
}

export const IqReplayControls: React.FC<IIqReplayControlsProps> = ({
  label,
  settings,
  active,
  busy,
  replay,
  onReplay,
  onStop,
  className,
  startLabel,
  referenceTime
}) => {
  const {files, update} = useReplayFiles();
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const disabled = active || busy || preparing;
  const limits = replayLimits(settings.decoder);
  const allowFast = [
    "none",
    "gps",
    "nxdn",
    "dmr",
    "ais",
    "goes",
    "adsb"
  ].includes(settings.decoder);
  const wav =
    settings.decoder === "goes" && /\.wav$/i.test(files.file?.name ?? "");
  const rate = files.rate ?? String(settings.sampleRate);
  const replayStatus = () => {
    if (replay?.phase === "playing") {
      return "Replaying";
    }
    if (replay?.phase === "complete") {
      return "Replay complete";
    }
    return "Replay stopped";
  };

  return (
    <>
      <p className="caption">
        SigMF metadata supplies the capture center, sample rate, format and
        original timestamp. Raw files use the current capture center and the
        settings below. File selections stay available when switching decoders
        until cleared or this page closes.
      </p>
      <div className={className}>
        <label>
          IQ recording
          <input
            type="file"
            aria-label={`${label} IQ recording`}
            accept={
              settings.decoder === "goes"
                ? ".cu8,.cs16,.cf32,.sigmf-data,.bin,.wav"
                : ".cu8,.cs16,.cf32,.sigmf-data,.bin"
            }
            disabled={disabled}
            onChange={(event) => {
              update({file: event.target.files?.[0]});
              setError("");
            }}
          />
        </label>
        <label>
          SigMF metadata
          <input
            type="file"
            aria-label={`${label} replay metadata`}
            accept=".sigmf-meta,.json"
            disabled={disabled}
            onChange={(event) => {
              update({metadata: event.target.files?.[0]});
              setError("");
            }}
          />
        </label>
        <label>
          Raw sample rate
          <input
            type="number"
            aria-label={`${label} replay sample rate`}
            min={limits.minRate}
            max={limits.maxRate}
            step="any"
            value={rate}
            disabled={disabled || !!files.metadata || wav}
            onChange={(event) => update({rate: event.target.value})}
          />
        </label>
        <label>
          Raw format
          <select
            aria-label={`${label} replay format`}
            value={files.format}
            disabled={disabled || !!files.metadata || wav}
            onChange={(event) =>
              update({format: event.target.value as IqFormat})
            }
          >
            {!limits.formats.includes(files.format) && (
              <option value={files.format} disabled>
                Unsupported selected format
              </option>
            )}
            {limits.formats.map((format) => {
              const formatLabel = () => {
                if (format === "cu8") {
                  return "CU8";
                }
                if (format === "cs16") {
                  return "CS16 little-endian";
                }
                return "CF32 little-endian";
              };
              return (
                <option key={format} value={format}>
                  {formatLabel()}
                </option>
              );
            })}
          </select>
        </label>
        {allowFast && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={files.fast}
              disabled={disabled}
              onChange={(event) => update({fast: event.target.checked})}
            />
            Process as fast as possible
          </label>
        )}
      </div>
      {files.file && (
        <p
          className="caption iq-replay-files"
          data-testid="replay-selected-files"
        >
          Selected IQ: {files.file.name}
          {files.metadata
            ? ` · SigMF: ${files.metadata.name}`
            : " · No metadata"}
        </p>
      )}
      <div className="iq-replay-actions">
        <button
          className="button"
          disabled={!files.file || disabled}
          onClick={() =>
            void (async () => {
              if (!files.file || disabled) {
                return;
              }
              setPreparing(true);
              setError("");
              try {
                const request = await inspectIqReplay(
                  files.file,
                  files.metadata,
                  {...settings, sampleRate: Number(rate)},
                  referenceTime?.(),
                  files.format
                );
                await onReplay({...request, fast: allowFast && files.fast});
              } catch (error) {
                setError(
                  error instanceof Error ? error.message : String(error)
                );
              } finally {
                setPreparing(false);
              }
            })()
          }
        >
          {preparing
            ? "Preparing replay…"
            : (startLabel ??
              `Replay ${label === "Spectrum" ? "spectrum" : label} IQ`)}
        </button>
        <button
          className="button secondary"
          disabled={disabled || (!files.file && !files.metadata)}
          onClick={() => {
            update({file: undefined, metadata: undefined});
            setError("");
          }}
        >
          Clear selected files
        </button>
      </div>
      {replay && (
        <p className="caption" role="status">
          {replayStatus()}
          {" · "}
          {replay.seconds.toFixed(3)} s · {replay.sampleRate / 1e6} MSPS
        </p>
      )}
      {active && replay?.phase === "playing" && (
        <button className="button" onClick={() => void onStop()}>
          Stop {label === "Spectrum" ? "spectrum" : label} replay
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
};
