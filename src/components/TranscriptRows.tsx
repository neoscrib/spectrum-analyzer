import type {TransmissionTranscript} from "../transcription/types";

interface ITranscriptRowsProps {
  scroll: React.RefObject<HTMLDivElement | null>;
  lastScrollGesture: React.RefObject<number>;
  setFollow: React.Dispatch<React.SetStateAction<boolean>>;
  rows: TransmissionTranscript[];
}

export const TranscriptRows: React.FC<ITranscriptRowsProps> = ({
  scroll,
  lastScrollGesture,
  setFollow,
  rows
}) => {
  return (
    <div
      className="transcription-history"
      ref={scroll}
      onWheel={() => {
        lastScrollGesture.current = performance.now();
      }}
      onTouchStart={() => {
        lastScrollGesture.current = performance.now();
      }}
      onTouchMove={() => {
        lastScrollGesture.current = performance.now();
      }}
      onPointerDown={() => {
        lastScrollGesture.current = performance.now();
      }}
      onKeyDown={() => {
        lastScrollGesture.current = performance.now();
      }}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (
          performance.now() - lastScrollGesture.current < 2000 &&
          el.scrollHeight - el.scrollTop - el.clientHeight > 45
        ) {
          setFollow(false);
        }
      }}
      aria-label="Transcript history"
      tabIndex={0}
    >
      {!rows.length && (
        <p className="caption">
          No matching transmissions. Enable transcription, then receive AM, FM,
          or clear P25 Trunking voice.
        </p>
      )}
      {rows.map((r) => (
        <article
          key={r.id}
          className="transcript-row"
          data-testid="transcript-row"
        >
          <header>
            <time dateTime={new Date(r.startedAt).toISOString()}>
              {new Date(r.startedAt).toLocaleString()}
            </time>
            <strong>{r.receiver.label}</strong>
            <span>
              {r.receiver.frequencyHz
                ? (r.receiver.frequencyHz / 1e6).toFixed(6) + " MHz"
                : "PCM"}{" "}
              · {r.receiver.modulation} · {r.receiver.source}
            </span>
            <span className={`chip transcript-${r.status}`}>{r.status}</span>
          </header>
          <p>
            {r.text ||
              (r.status === "filtered"
                ? "No speech / too brief"
                : r.error || "Waiting for speech…")}
          </p>
          <footer>
            {(r.durationMs / 1000).toFixed(2)} s · inference{" "}
            {(r.inferenceDurationMs / 1000).toFixed(2)} s · wait{" "}
            {(r.queueDurationMs / 1000).toFixed(2)} s
            {r.receiver.signalLevelDbfs !== undefined
              ? ` · ${r.receiver.signalLevelDbfs.toFixed(1)} dBFS`
              : ""}
            {r.receiver.sourceRadioId
              ? ` · Radio ${r.receiver.sourceRadioId}`
              : ""}
            {r.receiver.slot ? ` · slot ${r.receiver.slot}` : ""}
            {r.receiver.recordingFilename
              ? ` · IQ ${r.receiver.recordingFilename}`
              : ""}
            {r.truncated ? " · text limit reached" : ""}
          </footer>
          {r.error && r.text && <p className="error-text">{r.error}</p>}
          {(r.averageLogProbability !== undefined ||
            r.vadMaxProbability !== undefined) && (
            <details>
              <summary>Model metrics</summary>
              <p className="caption">
                Average token log probability:{" "}
                {r.averageLogProbability?.toFixed(3) ?? "—"} · no-speech
                probability: {r.noSpeechProbability?.toFixed(3) ?? "—"} · max
                VAD probability {r.vadMaxProbability?.toFixed(3) ?? "—"}. Model
                outputs; not calibrated confidence or RF measurements.
              </p>
            </details>
          )}
        </article>
      ))}
    </div>
  );
};
