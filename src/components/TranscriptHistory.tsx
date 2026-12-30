import {sourceRadioLabel} from "../transcription/text";
import {downloadText} from "../download";
import {useLayoutEffect, useRef, useState} from "react";
import type {TranscriptionController} from "../transcription/controller";
import type {
  TransmissionTranscript,
  TranscriptionState,
  SpeechReceiver
} from "../transcription/types";
import {TranscriptRows} from "./TranscriptRows";

export const textExport = (rows: TransmissionTranscript[]): string =>
  rows
    .map(({receiver, startedAt, text, status}) => {
      const frequency = receiver.frequencyHz
        ? (receiver.frequencyHz / 1e6).toFixed(6) + " MHz"
        : "PCM";
      const header = [
        new Date(startedAt).toISOString(),
        receiver.label,
        frequency,
        receiver.modulation,
        receiver.source,
        sourceRadioLabel(receiver)
      ]
        .filter(Boolean)
        .join(" · ");
      return header + "\n" + (text || `[${status}]`);
    })
    .join("\n\n");
interface ITranscriptHistoryProps {
  state: TranscriptionState;
  receivers: SpeechReceiver[];
  setError: React.Dispatch<React.SetStateAction<string>>;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  controller: TranscriptionController;
}

export const TranscriptHistory: React.FC<ITranscriptHistoryProps> = ({
  state,
  receivers,
  setError,
  run,
  controller
}) => {
  const [search, setSearch] = useState("");
  const [receiver, setReceiver] = useState("");
  const [frequency, setFrequency] = useState("");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [follow, setFollow] = useState(true);
  const scroll = useRef<HTMLDivElement>(null);
  const lastScrollGesture = useRef(-Infinity);
  useLayoutEffect(() => {
    if (follow && scroll.current) {
      scroll.current.scrollTop = 0;
    }
  }, [state.rows, follow]);
  const rows = state.rows.filter(
    (r) =>
      (!search ||
        `${r.text} ${r.receiver.label} ${r.receiver.modulation} ${sourceRadioLabel(r.receiver)}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (!receiver || r.receiver.id === receiver) &&
      (!frequency ||
        Math.abs(r.receiver.frequencyHz - Number(frequency) * 1e6) < 500) &&
      (!since || r.startedAt >= new Date(since).getTime()) &&
      (!until || r.startedAt <= new Date(until).getTime())
  );

  return (
    <>
      <div className="transcription-fields transcription-filters">
        <label>
          Search transcripts
          <input
            type="search"
            aria-label="Search transcripts"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          Receiver
          <select
            aria-label="Filter transcript receiver"
            value={receiver}
            onChange={(e) => setReceiver(e.target.value)}
          >
            <option value="">All receivers</option>
            {receivers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Frequency (MHz ±0.0005)
          <input
            type="number"
            step="any"
            aria-label="Filter transcript frequency"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
          />
        </label>
        <label>
          From
          <input
            type="datetime-local"
            aria-label="Transcripts from"
            value={since}
            onChange={(e) => setSince(e.target.value)}
          />
        </label>
        <label>
          Until
          <input
            type="datetime-local"
            aria-label="Transcripts until"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        </label>
      </div>
      <div className="transcription-actions">
        <label className="check">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => {
              lastScrollGesture.current = -Infinity;
              setFollow(e.target.checked);
            }}
          />
          Follow latest
        </label>
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(textExport(rows))
              .catch((e) => setError(String(e)))
          }
        >
          Copy transcripts
        </button>
        <button
          onClick={() =>
            downloadText(
              "spectrum-transcripts.json",
              JSON.stringify({version: 1, transcripts: rows}, null, 2),
              "application/json"
            )
          }
        >
          Export transcripts JSON
        </button>
        <button
          onClick={() =>
            downloadText(
              "spectrum-transcripts.txt",
              textExport(rows),
              "text/plain"
            )
          }
        >
          Export transcripts text
        </button>
        <button onClick={() => void run(() => controller.clearHistory())}>
          Clear transcript history
        </button>
      </div>
      <TranscriptRows
        scroll={scroll}
        lastScrollGesture={lastScrollGesture}
        setFollow={setFollow}
        rows={rows}
      />
    </>
  );
};
