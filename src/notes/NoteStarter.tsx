import {FileText, Radio} from "lucide-react";
import type {Note} from "./store";

interface INoteStarterProps {
  saving: boolean;
  edit: (note?: Note, insert?: boolean) => void;
  tuning: string;
}

export const NoteStarter: React.FC<INoteStarterProps> = ({
  saving,
  edit,
  tuning
}) => {
  return (
    <div className="notes-empty">
      <FileText size={36} strokeWidth={1.4} />
      <h3>Start a listening log</h3>
      <p>
        Keep station details, signal reports and tuning links together. Write in
        Markdown and click a frequency to tune.
      </p>
      <button
        className="button"
        disabled={saving}
        onClick={() => edit(undefined, true)}
      >
        <Radio size={17} /> Start with {tuning}
      </button>
    </div>
  );
};
