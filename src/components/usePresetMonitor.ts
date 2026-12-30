import {isList, finite, isRecord} from "../json";
import {
  type PresetLibrary,
  type PresetBank,
  type NfmTelemetry,
  type CaptureWindow,
  captureWindows,
  loadLibrary,
  toneLabel,
  type NfmFeed,
  type NfmMonitorConfig,
  type ActivityRecord
} from "../presets/model";
import {required} from "../required.ts";
import {useEffect, useMemo, useRef, useState} from "react";
import type {Settings} from "../model";

export interface PresetMonitorState {
  library: PresetLibrary;
  bank: PresetBank;
  setLibrary: React.Dispatch<React.SetStateAction<PresetLibrary>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  scan: boolean;
  stop: () => Promise<void>;
  setBankId: React.Dispatch<React.SetStateAction<string>>;
  setNotice: React.Dispatch<React.SetStateAction<string>>;
  pending: boolean;
  status: NfmTelemetry | null;
  windows: CaptureWindow[];
  switchWindow: (index: number) => Promise<void>;
  windowIndex: number;
  scanStatus: () => string;
  setScan: React.Dispatch<React.SetStateAction<boolean>>;
  history: ActivityRecord[];
  activeRecords: React.RefObject<Map<string, {id: string; start: number}>>;
  historyRef: React.RefObject<ActivityRecord[]>;
  setHistory: React.Dispatch<React.SetStateAction<ActivityRecord[]>>;
  error: string;
  notice: string;
}

const validObservation = (r: unknown): r is ActivityRecord =>
  isRecord(r) &&
  typeof r.id === "string" &&
  typeof r.name === "string" &&
  r.name.length <= 120 &&
  typeof r.presetId === "string" &&
  finite(r.frequency) &&
  finite(r.started) &&
  finite(r.duration) &&
  finite(r.level) &&
  typeof r.code === "string" &&
  (r.end === "active" ||
    r.end === "stopped" ||
    r.end === "retuned" ||
    r.end === "squelch") &&
  r.test === false;
export const loadHistory = (): ActivityRecord[] => {
  try {
    const data: unknown = JSON.parse(
      localStorage.getItem("spectrum-activity-v1") ?? "[]"
    );
    if (!isList(data)) {
      return [];
    }
    return data
      .filter(validObservation)
      .slice(0, 300)
      .map((r) => ({...r, end: r.end === "active" ? "stopped" : r.end}));
  } catch {
    return [];
  }
};
interface PresetMonitorOptions {
  feed: NfmFeed;
  source: "idle" | "live" | "test";
  generation: number;
  busy: boolean;
  onMonitor: (config: NfmMonitorConfig, center: number) => Promise<boolean>;
  settings: Settings;
  applied: NfmMonitorConfig | null;
  onStopMonitor: () => Promise<boolean>;
  scanPaused: boolean;
}

export const usePresetMonitor = ({
  feed,
  source,
  generation,
  busy,
  onMonitor,
  settings,
  applied,
  onStopMonitor,
  scanPaused
}: PresetMonitorOptions): PresetMonitorState => {
  const [library, setLibrary] = useState(loadLibrary);
  const [bankId, setBankId] = useState("frs-gmrs");
  const [scan, setScan] = useState(false);
  const [pending, setPending] = useState(false);
  const [windowIndex, setWindowIndex] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<ActivityRecord[]>(loadHistory);
  const historyRef = useRef(history);
  historyRef.current = history;
  const activeRecords = useRef(new Map<string, {id: string; start: number}>());
  const bank =
    library.banks.find((b) => b.id === bankId) ??
    required(library.banks[0], "preset bank");
  const windows = useMemo(() => captureWindows(bank), [bank]);
  const configKey = JSON.stringify(
    windows.map((w) => [
      w.key,
      w.center,
      w.presets.map(({name: _name, ...p}) => p)
    ])
  );
  const status = feed.status;
  const bankRef = useRef(bank);
  bankRef.current = bank;
  useEffect(() => {
    try {
      localStorage.setItem("spectrum-presets-v1", JSON.stringify(library));
    } catch {
      setError(
        "Preset storage is unavailable. Export JSON to save your banks."
      );
    }
  }, [library]);
  useEffect(() => {
    const timer = setInterval(() => {
      try {
        localStorage.setItem(
          "spectrum-activity-v1",
          JSON.stringify(historyRef.current.filter((r) => !r.test))
        );
      } catch {
        /* History is optional. */
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const entries = historyRef.current.map((r) => ({...r}));
    for (const e of feed.events) {
      if (e.open && !activeRecords.current.has(e.id)) {
        const preset = bankRef.current.presets.find(
          (p) =>
            p.id === e.id ||
            (p.decoder === "nfm" && p.frequency === e.frequency)
        );
        const record: ActivityRecord = {
          id: crypto.randomUUID(),
          presetId: e.id,
          name: preset?.name ?? "Manual NFM",
          frequency: e.frequency,
          started: Date.now(),
          duration: 0,
          level: e.level,
          code: e.ctcss || e.dcs.length ? toneLabel(e.ctcss, e.dcs) : "",
          test: source === "test",
          end: "active"
        };
        entries.unshift(record);
        activeRecords.current.set(e.id, {id: record.id, start: e.seconds});
      }
      if (!e.open) {
        const a = activeRecords.current.get(e.id);
        const record = entries.find((r) => r.id === a?.id);
        if (a && record) {
          record.duration = Math.max(0, e.seconds - a.start);
          record.end = "squelch";
        }
        activeRecords.current.delete(e.id);
      }
    }
    for (const ch of feed.status?.channels ?? []) {
      const a = activeRecords.current.get(ch.id);
      const record = entries.find((r) => r.id === a?.id);
      if (a && record) {
        record.duration = Math.max(0, ch.seconds - a.start);
        record.level = Math.max(record.level, ch.level);
        if (ch.ctcss || ch.dcs.length) {
          record.code = toneLabel(ch.ctcss, ch.dcs);
        }
      }
    }
    historyRef.current = entries.slice(0, 300);
    setHistory(historyRef.current);
  }, [feed]);
  useEffect(() => {
    if (!activeRecords.current.size) {
      return;
    }
    const entries = historyRef.current.map((r) =>
      r.end === "active"
        ? {
            ...r,
            end: source === "idle" ? ("stopped" as const) : ("retuned" as const)
          }
        : r
    );
    activeRecords.current.clear();
    historyRef.current = entries;
    setHistory(entries);
  }, [generation, source]);
  const switchWindow = async (index: number) => {
    const window = windows.at(index)!;
    if (!window || pending || busy) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const ok = await onMonitor(
        {
          bankId: bank.id,
          windowKey: window.key,
          presets: window.presets,
          holdId: null
        },
        window.center
      );
      if (ok) {
        setWindowIndex(index);
        setScan(true);
      } else {
        setScan(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setScan(false);
    } finally {
      setPending(false);
    }
  };
  useEffect(() => {
    if (!scan || pending || busy) {
      return;
    }
    if (
      source === "idle" ||
      settings.decoder !== "nfm" ||
      applied?.bankId !== bank.id
    ) {
      setScan(false);
      return;
    }
    if (
      !status ||
      status.windowKey !== applied.windowKey ||
      applied.holdId ||
      windows.length < 2
    ) {
      return;
    }
    if (status.seconds >= 0.75 && !status.channels.some((ch) => ch.carrier)) {
      void switchWindow((windowIndex + 1) % windows.length);
    }
  }, [
    scan,
    pending,
    busy,
    source,
    settings.decoder,
    applied,
    status,
    windowIndex,
    windows
  ]);
  const previousConfig = useRef(configKey);
  useEffect(() => {
    if (previousConfig.current === configKey) {
      return;
    }
    if (scan && (pending || busy)) {
      return;
    }
    previousConfig.current = configKey;
    if (scan && !pending && !busy) {
      if (windows.length) {
        void switchWindow(Math.min(windowIndex, windows.length - 1));
      } else {
        setScan(false);
        void onStopMonitor();
      }
    }
  }, [configKey, scan, pending, busy]);
  const stop = async () => {
    setScan(false);
    setPending(true);
    await onStopMonitor();
    setPending(false);
  };
  const selected = bank.presets.find((p) => p.id === status?.selectedId);
  const scanAction = () => {
    if (scanPaused) {
      return "Recording holds RF window";
    }
    if (applied?.holdId) {
      return "Holding channel";
    }
    return status?.channels.some((c) => c.carrier)
      ? "Activity · holding RF window"
      : "Scanning";
  };
  const scanStatus = () => {
    if (pending) {
      return "Applying capture window…";
    }
    if (scan) {
      return `${scanAction()} · window ${windowIndex + 1} / ${windows.length} · ${applied?.presets.length ?? 0} parallel receivers${selected ? ` · selected ${selected.name}` : ""}`;
    }
    return `${bank.presets.length} presets · ${windows.length} capture window${windows.length === 1 ? "" : "s"} for enabled NFM channels`;
  };

  return {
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
  };
};
