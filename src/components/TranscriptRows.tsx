import {TranscriptRow} from "./TranscriptRow";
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
          el.scrollTop > 24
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
          WWV, or clear NXDN48 or P25 voice.
        </p>
      )}
      {rows.toReversed().map((row) => (
        <TranscriptRow key={row.id} row={row} />
      ))}
    </div>
  );
};
