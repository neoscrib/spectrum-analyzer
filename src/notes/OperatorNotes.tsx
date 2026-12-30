import {ArrowLeft, HardDrive, NotebookPen, X} from "lucide-react";
import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import {NoteMarkdown} from "./NoteMarkdown";
import type {Note} from "./store";
import type {NoteTarget} from "../library/db";
import Library from "../library/Library";
import {Attachments} from "./Attachments";
import "./notes.css";
import {useNotebook} from "./useNotebook";
import {NoteEditor} from "./NoteEditor";
import {NoteReader} from "./NoteReader";
import {NoteList} from "./NoteList";
import {NoteBackup} from "./NoteBackup";
import {NoteStarter} from "./NoteStarter";
import {ConfirmationDialog} from "../components/ConfirmationDialog";

interface IOperatorNotesProps {
  open: boolean;
  target?: NoteTarget | undefined;
  onBrowse: (id: string) => void;
  onDismiss: () => void;
  settings: Settings;
  receiver: ReceiverInfo;
  blocked?: string | undefined;
  onTune: (s: Settings) => Promise<boolean>;
  receiverError: string;
}

export const OperatorNotes: React.FC<IOperatorNotesProps> = ({
  open,
  target,
  onBrowse,
  onDismiss,
  settings,
  receiver,
  blocked,
  onTune,
  receiverError
}) => {
  const book = useNotebook({
    open,
    target,
    settings,
    blocked,
    onTune,
    receiver,
    onDismiss
  });
  const {
    assets,
    saving,
    setPicking,
    addFiles,
    insertText,
    setDraft,
    loading,
    draft,
    current,
    tune,
    preview,
    tuning,
    dirty,
    leave,
    setDetail,
    persist,
    edit,
    dialog,
    close,
    picking,
    detail,
    error,
    tuneFailed,
    attach
  } = book;

  if (!open) {
    return null;
  }
  const attachments = (note: Note, editing = false) => {
    return (
      <Attachments
        ids={note.attachments ?? []}
        items={assets}
        editing={editing}
        disabled={saving}
        onBrowse={onBrowse}
        onLibrary={() => setPicking(true)}
        onFiles={(files) => void addFiles(files)}
        onInsert={insertText}
        onRemove={(id) =>
          setDraft({
            ...note,
            attachments: note.attachments?.filter((a) => a !== id)
          })
        }
      />
    );
  };

  const displayed = draft ?? current;
  const renderNote = (n: Note) => {
    return n.body.trim() ? (
      <NoteMarkdown
        body={n.body}
        assets={assets}
        onBrowse={onBrowse}
        decoder={n.decoder ?? settings.decoder}
        disabled={!!blocked || saving}
        onTune={(link) => void tune(link)}
      />
    ) : (
      <p className="note-muted">No text yet.</p>
    );
  };

  const renderEditor = () => {
    if (draft) {
      return (
        <NoteEditor
          draft={draft}
          renderNote={renderNote}
          attachments={attachments}
          current={current}
          book={book}
        />
      );
    }
    if (current) {
      return (
        <NoteReader
          current={current}
          settings={settings}
          renderNote={renderNote}
          attachments={attachments}
          book={book}
        />
      );
    }
    return (
      !loading && <NoteStarter saving={saving} edit={edit} tuning={tuning} />
    );
  };

  return (
    <dialog
      className="operator-notes"
      ref={dialog}
      aria-labelledby="notes-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          close();
        }
      }}
      onKeyDown={(e) => {
        if (
          !picking &&
          draft &&
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "s"
        ) {
          e.preventDefault();
          void persist(draft);
        }
      }}
    >
      <div className="notebook" data-detail={detail}>
        <div className="notes-heading">
          <NotebookPen size={21} aria-hidden />
          <h2 id="notes-title">Operator's Notes</h2>
          <span className="notes-storage">
            <HardDrive size={15} />{" "}
            {dirty ? "Unsaved changes" : "Stored on this device"}
          </span>
          <button
            className="icon-button"
            aria-label="Close notes"
            disabled={saving}
            onClick={close}
          >
            <X size={20} />
          </button>
        </div>
        {error && (
          <p role="alert" className="note-alert">
            {error}
          </p>
        )}
        <div className="notes-body">
          <nav aria-label="Notes list" className="notes-list">
            <NoteList book={book} />
            <NoteBackup book={book} />
          </nav>
          <section className="note-sheet" aria-label="Note">
            <button
              className="note-back"
              disabled={saving}
              onClick={() => leave(() => setDetail(false))}
            >
              <ArrowLeft size={16} /> All notes
            </button>
            {tuneFailed && (
              <p role="alert" className="note-alert">
                {receiverError || "The receiver is busy. Try again."}
              </p>
            )}
            {displayed && blocked && (!draft || preview) && (
              <p role="status" className="note-alert">
                {blocked}
              </p>
            )}
            {renderEditor()}
          </section>
        </div>
      </div>
      {picking && (
        <Library
          onClose={() => setPicking(false)}
          onAttach={(item) => {
            attach(item);
            setPicking(false);
          }}
        />
      )}
      <ConfirmationDialog
        request={book.confirmation}
        onDismiss={book.dismissConfirmation}
      />
    </dialog>
  );
};

export default OperatorNotes;
