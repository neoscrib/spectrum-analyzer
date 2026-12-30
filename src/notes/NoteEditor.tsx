import {useLayoutEffect} from "react";
import {Check, FolderOpen, Radio} from "lucide-react";
import {decoders, type DecoderId} from "../model";
import type {Note} from "./store";
import type {useNotebook} from "./useNotebook";

interface INoteEditorProps {
  renderNote: (n: Note) => React.JSX.Element;
  attachments: (note: Note, editing?: boolean) => React.JSX.Element;
  current: Note | undefined;
  draft: Note;
  book: Pick<
    ReturnType<typeof useNotebook>,
    | "title"
    | "saving"
    | "setDraft"
    | "folders"
    | "preview"
    | "setPreview"
    | "setError"
    | "setTuneFailed"
    | "insertText"
    | "tuning"
    | "editor"
    | "dirty"
    | "leave"
    | "setDetail"
    | "loading"
    | "persist"
  >;
}

export const NoteEditor: React.FC<INoteEditorProps> = ({
  draft,
  renderNote,
  attachments,
  current,
  book
}) => {
  const {
    title,
    saving,
    setDraft,
    folders,
    preview,
    setPreview,
    setError,
    setTuneFailed,
    insertText,
    tuning,
    editor,
    dirty,
    leave,
    setDetail,
    loading,
    persist
  } = book;
  const savedStatus = draft.updated ? "Saved locally" : "New note";
  useLayoutEffect(() => {
    // Focus the new draft before a click or keystroke can move focus elsewhere.
    const field = draft.updated ? editor : title;
    field.current?.focus();
  }, [draft.id, draft.updated, editor, title]);

  return (
    <>
      <input
        className="note-title"
        ref={title}
        value={draft.title}
        disabled={saving}
        placeholder="Note title"
        aria-label="Note title"
        onChange={(e) => setDraft({...draft, title: e.target.value})}
      />
      <div className="note-properties">
        <label className="note-decoder">
          Default decoder
          <select
            value={draft.decoder ?? ""}
            disabled={saving}
            onChange={(e) =>
              setDraft({
                ...draft,
                decoder: (e.target.value || undefined) as DecoderId | undefined
              })
            }
          >
            <option value="">Keep current decoder</option>
            {decoders.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="note-decoder">
          <FolderOpen size={15} /> Folder
          <input
            list="note-folders"
            placeholder="Top level"
            value={draft.folder ?? ""}
            disabled={saving}
            onChange={(e) => setDraft({...draft, folder: e.target.value})}
          />
          <datalist id="note-folders">
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="note-toolbar">
        <div role="group" aria-label="Markdown editor mode">
          <button
            aria-pressed={!preview}
            onClick={() => {
              setPreview(false);
              setError("");
              setTuneFailed(false);
            }}
          >
            Write
          </button>
          <button aria-pressed={preview} onClick={() => setPreview(true)}>
            Preview
          </button>
        </div>
        {!preview && (
          <button
            className="note-insert"
            disabled={saving}
            onClick={() => insertText(tuning)}
            title={"Insert " + tuning}
          >
            <Radio size={16} /> Insert tuning <span>{tuning}</span>
          </button>
        )}
      </div>
      {preview ? (
        <div className="note-reading">{renderNote(draft)}</div>
      ) : (
        <textarea
          ref={editor}
          className="note-editor"
          aria-label="Note Markdown"
          disabled={saving}
          placeholder="Write in Markdown…"
          value={draft.body}
          onChange={(e) => setDraft({...draft, body: e.target.value})}
        />
      )}
      <p className="note-hint">
        Frequencies like <code>461.15 MHz</code> use the default decoder. Add a
        mode to override it, like <code>162.425 MHz (NFM)</code>.
      </p>
      {!preview ? attachments(draft, true) : attachments(draft)}
      <div className="note-actions">
        <span className="note-muted">
          {dirty ? "Unsaved changes" : savedStatus}
        </span>
        <button
          className="button"
          disabled={saving}
          onClick={() => leave(() => setDetail(!!current))}
        >
          Cancel
        </button>
        <button
          className="button primary"
          disabled={saving || loading}
          onClick={() => void persist(draft)}
          title="Save note (Ctrl or ⌘ + S)"
        >
          <Check size={16} />
          Save note
        </button>
      </div>
    </>
  );
};
