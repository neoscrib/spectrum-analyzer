import {
  AudioLines,
  CircleHelp,
  NotebookPen,
  LibraryBig,
  LoaderCircle
} from "lucide-react";
import {AppAccess} from "../components/AppAccess";
import {decoders} from "../model";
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
    hardware: {active, busy, recordLocked, searchMode, source, receiver},
    display: {displaySettings}
  } = useAnalyzer();

  const {decoder, channel, center} = displaySettings;
  const frequency = decoder === "none" ? center : channel;
  const label =
    decoder === "none"
      ? "Spectrum only"
      : decoders.find((d) => d.id === decoder)?.name.split(" · ")[0];
  const connectionLabel = () => {
    if (searchMode) {
      if (searchMode === "dmr") {
        return "Discovering DMR channels…";
      }
      return "Finding frequency…";
    }
    if (busy) {
      return "Applying…";
    }
    if (source === "live") {
      return `${receiver.name} connected`;
    }
    if (source === "replay") {
      return "Replaying local I/Q";
    }
    if (source === "test") {
      return "Generated test signal";
    }
    return "Receiver disconnected";
  };

  return (
    <header className="app-header">
      <h1>
        <a className="brand" href="/" aria-label="Spectrum home">
          <div className="brand-mark">
            <AudioLines size={25} strokeWidth={1.7} />
          </div>
          <span>
            Spectrum<span className="brand-sub">SDR ANALYZER</span>
          </span>
        </a>
      </h1>
      <div className="header-context">
        <span className="context-mode">{label}</span>
        <span className="context-channel">
          {(frequency / 1e6).toFixed(frequency % 100 ? 6 : 4)} <span>MHz</span>
        </span>
      </div>
      <div className="header-right">
        <div
          role="status"
          className={active ? "connection-pill connected" : "connection-pill"}
        >
          <span aria-hidden />
          {connectionLabel()}
        </div>
        <button
          className="app-access-button library-launch"
          aria-label="Recording library"
          title="Recording library"
          aria-haspopup="dialog"
          onClick={() => setLibraryId("")}
        >
          <LibraryBig size={17} aria-hidden />
          <LoaderCircle className="dialog-spinner" size={17} aria-hidden />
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
          <LoaderCircle className="dialog-spinner" size={17} aria-hidden />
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
