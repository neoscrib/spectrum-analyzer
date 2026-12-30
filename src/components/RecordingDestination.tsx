import {canStoreFiles} from "../library/storage";
import {MEMORY_LIMIT} from "../recording/model";
import {NoteField} from "../recording/NoteField";
import {size} from "./recording-size";

interface IRecordingDestinationProps {
  mode: "disk" | "download" | "library";
  byteRate: number;
  locked: boolean;
  setMode: React.Dispatch<
    React.SetStateAction<"disk" | "download" | "library">
  >;
  folderAvailable: boolean;
  seconds: number;
  setSeconds: React.Dispatch<React.SetStateAction<number>>;
  folder: string | undefined;
  setFolder: React.Dispatch<React.SetStateAction<string | undefined>>;
}

export const RecordingDestination: React.FC<IRecordingDestinationProps> = ({
  mode,
  byteRate,
  locked,
  setMode,
  folderAvailable,
  seconds,
  setSeconds,
  folder,
  setFolder
}) => {
  const destinationHint = () => {
    if (mode === "disk") {
      return "Choose a folder once for this recording.";
    }
    if (mode === "library") {
      return "Saved locally in browser storage. Clearing site data deletes these recordings.";
    }
    return `Kept in memory until downloaded. Stops at ${size(MEMORY_LIMIT)} (about ${(MEMORY_LIMIT / byteRate).toFixed(1)} seconds), even if a longer duration is selected.`;
  };

  return (
    <>
      <label className="field-label" htmlFor="iq-storage">
        Save destination
      </label>
      <select
        id="iq-storage"
        value={mode}
        disabled={locked}
        onChange={(e) => setMode(e.target.value as typeof mode)}
      >
        <option value="library" disabled={!canStoreFiles()}>
          Library · on this device
        </option>
        <option value="disk" disabled={!folderAvailable}>
          Folder · stream to disk
        </option>
        <option value="download">Download · up to 64 MiB</option>
      </select>
      <label className="field-label" htmlFor="iq-duration">
        Recording duration
      </label>
      <select
        id="iq-duration"
        value={seconds}
        disabled={locked}
        onChange={(e) => setSeconds(Number(e.target.value))}
      >
        {[2, 5, 10, 30, 60, 300, 900, 1800, 3600].map((duration) => (
          <option key={duration} value={duration}>
            {duration < 60
              ? `${duration} seconds`
              : `${duration / 60} minute${duration > 60 ? "s" : ""}`}{" "}
            · {size(duration * byteRate)}
          </option>
        ))}
        <option value="0">Until stopped</option>
      </select>
      {mode === "library" && (
        <NoteField folder={folder} change={setFolder} disabled={locked} />
      )}
      <p className="caption iq-storage-note">{destinationHint()}</p>
    </>
  );
};
