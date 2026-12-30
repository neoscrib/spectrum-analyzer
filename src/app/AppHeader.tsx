import {AudioLines, CircleHelp, NotebookPen, LibraryBig} from "lucide-react";
import {AppAccess} from "../components/AppAccess";
import {useAnalyzer} from "./useAnalyzer";

export const AppHeader: React.FC = () => {
  const {
    workspace: {
      setLibraryId,
      notesOpen,
      setNoteTarget,
      setNotesOpen,
      setHelp,
      help
    },
    hardware: {active, busy, recordLocked}
  } = useAnalyzer();

  return (
    <header className="app-header">
      <a className="brand" href="/" aria-label="Spectrum home">
        <div className="brand-mark">
          <AudioLines size={25} strokeWidth={1.7} />
        </div>
        <span>
          Spectrum<span className="brand-sub">SDR ANALYZER</span>
        </span>
      </a>
      <div className="header-right">
        <span className="local-badge">
          <span /> Decoding stays in this browser
        </span>
        <button
          className="app-access-button library-launch"
          aria-label="Recording library"
          title="Recording library"
          aria-haspopup="dialog"
          onClick={() => setLibraryId("")}
        >
          <LibraryBig size={17} />
          <span>Library</span>
        </button>
        <button
          type="button"
          className="app-access-button notes-launch"
          aria-label="Operator's Notes"
          title="Operator's Notes"
          aria-haspopup="dialog"
          aria-expanded={!!notesOpen}
          onClick={() => {
            setNoteTarget(undefined);
            setNotesOpen(true);
          }}
        >
          <NotebookPen size={17} aria-hidden />
          <span>Operator's Notes</span>
        </button>
        <AppAccess canUpdate={!active && !busy && !recordLocked} />
        <button
          className="icon-button help-button"
          onClick={() => setHelp(!help)}
          aria-expanded={help}
          aria-label="Receiver help"
        >
          <CircleHelp size={19} />
        </button>
      </div>
    </header>
  );
};
