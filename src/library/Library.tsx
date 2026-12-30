import {LibraryBig, X} from "lucide-react";
import type {Asset, NoteTarget} from "./db";
import {canStoreFiles} from "./storage";
import "./library.css";
import {useLibrary} from "./useLibrary";
import {LibraryTools} from "./LibraryTools";
import {LibraryItem} from "./LibraryItem";
import {ConfirmationDialog} from "../components/ConfirmationDialog";

interface ILibraryProps {
  focusId?: string;
  blocked?: boolean;
  playing?: string | undefined;
  onClose: () => void;
  onReplay?: (item: Asset, spectrum: boolean) => Promise<void>;
  onNote?: ((target: NoteTarget) => void) | undefined;
  onAttach?: (item: Asset) => void;
}

export const Library: React.FC<ILibraryProps> = ({
  focusId,
  blocked,
  playing,
  onClose,
  onReplay,
  onNote,
  onAttach
}) => {
  const library = useLibrary({focusId});
  const {modal, working, items, reset, selected, status, error, matches} =
    library;

  return (
    <dialog
      ref={modal}
      className="library-dialog"
      aria-labelledby="library-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!working) {
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !working) {
          onClose();
        }
      }}
    >
      <div className="library-inner">
        <header>
          <LibraryBig size={20} />
          <h2 id="library-heading">
            {onAttach ? "Attach from library" : "Recording library"}
          </h2>
          <button
            className="icon-button"
            disabled={working}
            aria-label="Close library"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        <div className="library-scroll">
          <LibraryTools library={library} />
          {!canStoreFiles() && (
            <p className="library-error">
              File storage requires a browser with OPFS support on HTTPS or
              localhost.
            </p>
          )}
          {selected && (
            <button className="library-link" onClick={reset}>
              Show all files
            </button>
          )}
          {status && <p role="status">{status}</p>}
          {error && (
            <p className="library-error" role="alert">
              {error}
            </p>
          )}
          {!working && !matches.length && (
            <p className="library-empty">
              {items.length
                ? "No matching files."
                : "Choose Library as your recording destination, or add files from this device."}
            </p>
          )}
          {matches.map((item) => {
            return (
              <LibraryItem
                key={item.id}
                item={item}
                onAttach={onAttach}
                onReplay={onReplay}
                blocked={blocked}
                onNote={onNote}
                focusId={focusId}
                playing={playing}
                library={library}
              />
            );
          })}
        </div>
      </div>
      <ConfirmationDialog
        request={library.confirmation}
        onDismiss={library.dismissConfirmation}
      />
    </dialog>
  );
};

export default Library;
