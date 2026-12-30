import {Download, Pencil, Radio, Trash2} from "lucide-react";
import {download} from "../meteor/iq";
import type {Settings} from "../model";
import type {Note} from "./store";
import {decoderLabel} from "./tuning";
import type {useNotebook} from "./useNotebook";
import {timestamp} from "./note-time";

interface INoteReaderProps {
  current: Note;
  settings: Settings;
  renderNote: (n: Note) => React.JSX.Element;
  attachments: (note: Note, editing?: boolean) => React.JSX.Element;
  book: Pick<
    ReturnType<typeof useNotebook>,
    "saving" | "setDeleting" | "deleting" | "edit" | "persist"
  >;
}

export const NoteReader: React.FC<INoteReaderProps> = ({
  current,
  settings,
  renderNote,
  attachments,
  book
}) => {
  const {saving, setDeleting, deleting, edit, persist} = book;

  return (
    <>
      <div className="note-actions">
        <span className="note-muted">{timestamp.format(current.updated)}</span>
        <button
          className="icon-button"
          aria-label="Download Markdown"
          title="Download Markdown"
          onClick={() =>
            download(
              new Blob(["# " + current.title + "\n\n" + current.body], {
                type: "text/markdown;charset=utf-8"
              }),
              current.title.replace(/[\\/:*?"<>|]/g, "-") + ".md"
            )
          }
        >
          <Download size={17} />
        </button>
        <button
          className="icon-button"
          aria-label="Delete note"
          title="Delete note"
          disabled={saving}
          onClick={() => setDeleting(!deleting)}
        >
          <Trash2 size={17} />
        </button>
        <button
          className="button"
          onClick={() => edit(current)}
          disabled={saving}
        >
          <Pencil size={15} />
          Edit
        </button>
      </div>
      {deleting && (
        <div className="note-actions note-alert" role="alert">
          <span>Delete this note permanently?</span>
          <button
            className="button"
            disabled={saving}
            onClick={() => setDeleting(false)}
          >
            Cancel
          </button>
          <button
            className="button note-delete"
            disabled={saving}
            onClick={() => void persist(current, true)}
          >
            Delete
          </button>
        </div>
      )}
      <div className="note-reading">
        <h2 className="note-title">{current.title}</h2>
        <div className="note-default">
          <Radio size={15} />
          {current.decoder ? "Default decoder" : "Current decoder"} ·{" "}
          {decoderLabel(current.decoder ?? settings.decoder)}
        </div>
        {renderNote(current)}
        {attachments(current)}
      </div>
    </>
  );
};
