import {CollapsibleSection} from "./CollapsibleSection";
import {useState} from "react";
import type {Settings} from "../model";
import {
  validateLibrary,
  type FrequencyPreset,
  type NfmFeed,
  type NfmMonitorConfig
} from "../presets/model";
import {PresetEditor} from "./PresetEditor";
import {PresetTable} from "./PresetTable";
import {PresetBankTools} from "./PresetBankTools";
import {PresetHistory} from "./PresetHistory";
import {usePresetMonitor} from "./usePresetMonitor";
import {PresetToolbar} from "./PresetToolbar";
import {PresetHeading} from "./PresetHeading";

interface IPresetPanelProps {
  settings: Settings;
  source: "idle" | "live" | "test";
  busy: boolean;
  scanPaused?: boolean;
  feed: NfmFeed;
  generation: number;
  applied: NfmMonitorConfig | null;
  onTune: (preset: FrequencyPreset) => Promise<boolean>;
  onMonitor: (config: NfmMonitorConfig, center: number) => Promise<boolean>;
  onStopMonitor: () => Promise<boolean>;
  onHold: (id: string | null) => void;
}

export const PresetPanel: React.FC<IPresetPanelProps> = ({
  settings,
  source,
  busy,
  scanPaused = false,
  feed,
  generation,
  applied,
  onTune,
  onMonitor,
  onStopMonitor,
  onHold
}) => {
  const {
    library,
    bank,
    setLibrary,
    setError,
    scan,
    stop,
    setBankId,
    setNotice,
    pending,
    status,
    windows,
    switchWindow,
    windowIndex,
    scanStatus,
    setScan,
    history,
    activeRecords,
    historyRef,
    setHistory,
    error,
    notice
  } = usePresetMonitor({
    feed,
    source,
    generation,
    busy,
    onMonitor,
    settings,
    applied,
    onStopMonitor,
    scanPaused
  });
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<FrequencyPreset | null>(null);
  const [editFrequency, setEditFrequency] = useState("");
  const updateBank = (presets: FrequencyPreset[]) => {
    const next = {
      ...library,
      banks: library.banks.map((b) => (b.id === bank.id ? {...b, presets} : b))
    };
    validateLibrary(next);
    setLibrary(next);
  };
  const edit = (preset: FrequencyPreset) => {
    setEditor({...preset});
    setEditFrequency((preset.frequency / 1e6).toFixed(4));
  };
  const add = () =>
    edit({
      id: crypto.randomUUID(),
      name: "New frequency",
      frequency: settings.channel,
      decoder: ["nfm", "am", "wfm"].includes(settings.decoder)
        ? (settings.decoder as FrequencyPreset["decoder"])
        : "nfm",
      bandwidth: ["nfm", "am", "wfm"].includes(settings.decoder)
        ? settings.bandwidth
        : 12500,
      deviation: settings.nfmDeviation,
      squelch: settings.squelch,
      tone: settings.tone,
      enabled: true
    });
  const save = () => {
    if (!editor) {
      return;
    }
    try {
      const p = {
        ...editor,
        frequency: Math.round(Number(editFrequency) * 1e6)
      };
      updateBank([...bank.presets.filter((p) => p.id !== editor.id), p]);
      setEditor(null);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Keep bank selection and activity history mounted across decoder changes.
  if (settings.decoder !== "nfm") {
    return null;
  }

  return (
    <CollapsibleSection
      className="preset-panel panel"
      aria-label="Frequency presets"
      title="Frequency banks"
      header={
        <PresetHeading
          library={library}
          scan={scan}
          stop={stop}
          setLibrary={setLibrary}
          setBankId={setBankId}
          setNotice={setNotice}
          setError={setError}
        />
      }
    >
      <PresetToolbar
        bank={bank}
        scan={scan}
        pending={pending}
        setBankId={setBankId}
        setQuery={setQuery}
        setEditor={setEditor}
        library={library}
        query={query}
        add={add}
        stop={stop}
        busy={busy}
        status={status}
        applied={applied}
        onHold={onHold}
        windows={windows}
        switchWindow={switchWindow}
        windowIndex={windowIndex}
      />
      <div
        className={`preset-monitor-status ${scan ? "monitoring" : ""}`}
        role="status"
        data-testid="preset-monitor-status"
      >
        {scanStatus()}
      </div>
      <p className="caption">
        One active channel plays at a time. All enabled NFM channels in the
        current window are monitored together; other windows are unobserved
        until the tuner switches. Carrier activity holds the window. AM/WFM
        presets support individual tuning.
      </p>
      {source === "test" && (
        <p className="preset-test-label">
          TEST SOURCE · Generated activity is labelled and excluded from saved
          RF history.
        </p>
      )}
      {editor && (
        <PresetEditor
          save={save}
          bank={bank}
          editor={editor}
          setEditor={setEditor}
          editFrequency={editFrequency}
          setEditFrequency={setEditFrequency}
        />
      )}
      <PresetTable
        bank={bank}
        query={query}
        scan={scan}
        status={status}
        applied={applied}
        settings={settings}
        pending={pending}
        busy={busy}
        updateBank={updateBank}
        setError={setError}
        setScan={setScan}
        onTune={onTune}
        edit={edit}
      />
      <PresetBankTools
        library={library}
        setLibrary={setLibrary}
        setBankId={setBankId}
        setError={setError}
        scan={scan}
        bank={bank}
        pending={pending}
      />
      <PresetHistory
        history={history}
        activeRecords={activeRecords}
        historyRef={historyRef}
        setHistory={setHistory}
      />
      {error && (
        <p className="p25-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="p25-notice" role="status">
          {notice}
        </p>
      )}
    </CollapsibleSection>
  );
};
