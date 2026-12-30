import {sourceRadioLabel} from "../transcription/text";
import {memo} from "react";
import type {TransmissionTranscript} from "../transcription/types";
import {Summary} from "./Summary";

interface ITranscriptRowProps {
  row: TransmissionTranscript;
}

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
});

const channel = ({receiver: r}: TransmissionTranscript): string => {
  const parts = [];
  if (r.frequencyHz) {
    parts.push((r.frequencyHz / 1e6).toFixed(6) + " MHz");
  }
  if (r.modulation !== r.label) {
    parts.push(r.modulation);
  }
  const radio = sourceRadioLabel(r);
  if (radio) {
    parts.push(radio);
  }
  if (r.slot) {
    parts.push("Slot " + r.slot);
  }
  return [...parts, r.source].join(" · ");
};

const message = (row: TransmissionTranscript): string => {
  if (row.text) {
    return row.text;
  }
  if (row.status === "filtered") {
    return "No speech / too brief";
  }
  return row.error || "Waiting for speech…";
};

export const TranscriptRow: React.FC<ITranscriptRowProps> =
  memo<ITranscriptRowProps>(({row}) => {
    const started = new Date(row.startedAt);
    const timestamp = started.toLocaleString();
    const hasMetrics =
      row.averageLogProbability !== undefined ||
      row.noSpeechProbability !== undefined ||
      row.vadMaxProbability !== undefined;

    return (
      <article className="transcript-row" data-testid="transcript-row">
        <details>
          <Summary>
            <time dateTime={started.toISOString()} title={timestamp}>
              {clock.format(started)}
            </time>
            <strong>{row.receiver.label}</strong>
            <span className="transcript-channel">{channel(row)}</span>
            <span className="transcript-duration">
              {(row.durationMs / 1000).toFixed(2)} s
            </span>
            <span className={`chip transcript-${row.status}`}>
              {row.status}
            </span>
          </Summary>
          <div className="transcript-details caption">
            <p>
              {timestamp} · Inference{" "}
              {(row.inferenceDurationMs / 1000).toFixed(2)} s{" · Queue "}
              {(row.queueDurationMs / 1000).toFixed(2)} s
              {row.receiver.signalLevelDbfs !== undefined &&
                ` · ${row.receiver.signalLevelDbfs.toFixed(1)} dBFS`}
              {row.receiver.recordingFilename &&
                ` · IQ ${row.receiver.recordingFilename}`}
            </p>
            {hasMetrics && (
              <p>
                Model metrics · Average token log probability{" "}
                {row.averageLogProbability?.toFixed(3) ?? "—"} · No-speech
                probability {row.noSpeechProbability?.toFixed(3) ?? "—"} · Max
                VAD probability {row.vadMaxProbability?.toFixed(3) ?? "—"}.
                These values are model outputs and do not measure confidence or
                RF quality.
              </p>
            )}
          </div>
        </details>
        <p className={row.text ? "transcript-text" : "transcript-text caption"}>
          {message(row)}
          {row.truncated && (
            <span className="caption"> · Text limit reached</span>
          )}
        </p>
        {row.error && row.text && <p className="error-text">{row.error}</p>}
      </article>
    );
  });
