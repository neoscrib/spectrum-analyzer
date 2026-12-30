import {Plus, ScanLine, Pause, Play} from "lucide-react";
import type {
  FrequencyPreset,
  NfmMonitorConfig,
  PresetBank,
  PresetLibrary,
  NfmTelemetry,
  CaptureWindow
} from "../presets/model";

interface IPresetToolbarProps {
  bank: PresetBank;
  scan: boolean;
  pending: boolean;
  setBankId: React.Dispatch<React.SetStateAction<string>>;
  setQuery: React.Dispatch<React.SetStateAction<string>>;
  setEditor: React.Dispatch<React.SetStateAction<FrequencyPreset | null>>;
  library: PresetLibrary;
  query: string;
  add: () => void;
  stop: () => Promise<void>;
  busy: boolean;
  status: NfmTelemetry | null;
  applied: NfmMonitorConfig | null;
  onHold: (id: string | null) => void;
  windows: CaptureWindow[];
  switchWindow: (index: number) => Promise<void>;
  windowIndex: number;
}

export const PresetToolbar: React.FC<IPresetToolbarProps> = ({
  bank,
  scan,
  pending,
  setBankId,
  setQuery,
  setEditor,
  library,
  query,
  add,
  stop,
  busy,
  status,
  applied,
  onHold,
  windows,
  switchWindow,
  windowIndex
}) => {
  return (
    <div className="preset-toolbar">
      <label className="preset-field">
        Radio service / bank
        <select
          aria-label="Radio service / bank"
          value={bank.id}
          disabled={scan || pending}
          onChange={(e) => {
            setBankId(e.target.value);
            setQuery("");
            setEditor(null);
          }}
        >
          {library.banks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <input
        aria-label="Search frequency presets"
        placeholder="Search channels or frequencies…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <button onClick={add} disabled={pending}>
        <Plus size={14} /> Save frequency
      </button>
      {scan ? (
        <>
          <button onClick={() => void stop()} disabled={busy || pending}>
            Stop monitoring
          </button>
          <button
            disabled={
              busy || pending || (!status?.selectedId && !applied?.holdId)
            }
            onClick={() =>
              onHold(applied?.holdId ? null : (status?.selectedId ?? null))
            }
          >
            {applied?.holdId ? <Play size={14} /> : <Pause size={14} />}{" "}
            {applied?.holdId ? "Resume scan" : "Hold channel"}
          </button>
          {windows.length > 1 && (
            <button
              disabled={busy || pending}
              onClick={() =>
                void switchWindow((windowIndex + 1) % windows.length)
              }
            >
              Next window
            </button>
          )}
        </>
      ) : (
        <button
          className="preset-monitor"
          disabled={busy || pending || !windows.length}
          onClick={() => void switchWindow(0)}
        >
          <ScanLine size={15} />
          {pending ? "Starting…" : "Monitor / scan bank"}
        </button>
      )}
    </div>
  );
};
