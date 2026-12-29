import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Download,
  FileText,
  HardDrive,
  NotebookPen,
  Pencil,
  Plus,
  Radio,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { download } from "../meteor/iq";
import { decoders, type DecoderId, type Settings } from "../model";
import type { ReceiverInfo } from "../sources/model";
import { exportBackup } from "./backup";
import { NoteMarkdown } from "./Markdown";
import { importBackup, readNotes, writeNote, type Note } from "./store";
import { decoderLabel, noteSettings, tuningText, type Tuning } from "./tuning";
import "./notes.css";

interface Props {
  open: boolean;
  onDismiss(): void;
  settings: Settings;
  receiver: ReceiverInfo;
  blocked?: string;
  onTune(s: Settings): Promise<boolean>;
  receiverError: string;
}

const date = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const timestamp = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function OperatorNotes({
  open,
  onDismiss,
  settings,
  receiver,
  blocked,
  onTune,
  receiverError,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState(false);
  const [draft, setDraft] = useState<Note>();
  const [preview, setPreview] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [backupStatus, setBackupStatus] = useState("");
  const [tuneFailed, setTuneFailed] = useState(false);
  const current = notes.find((n) => n.id === selected);
  const dirty =
    draft &&
    (!!draft.updated
      ? draft.title !== current?.title ||
        draft.body !== current?.body ||
        draft.decoder !== current?.decoder
      : !!draft.title || !!draft.body || !!draft.decoder);

  useEffect(() => {
    if (!open) return;
    const panel = dialog.current!;
    panel.showModal();
    let active = true;
    setLoading(true);
    setBackupStatus("");
    setDeleting(false);
    setTuneFailed(false);
    setError("");
    void readNotes()
      .then((rows) => {
        if (!active) return;
        setNotes(rows);
        setSelected((id) =>
          rows.some((n) => n.id === id) ? id : (rows[0]?.id ?? ""),
        );
      })
      .catch((e) => {
        if (active) setError("Could not load local notes. " + message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      panel.close();
    };
  }, [open]);

  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!open) return null;
  const filter = query.trim().toLowerCase();
  const matches = notes.filter(
    (n) =>
      !filter ||
      [n.title, n.body, n.decoder].some((s) =>
        s?.toLowerCase().includes(filter),
      ),
  );
  const tuning = tuningText(settings);

  function reset() {
    setError("");
    setBackupStatus("");
    setTuneFailed(false);
    setDeleting(false);
    setPreview(false);
    setDraft(undefined);
  }
  function leave() {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return false;
    reset();
    return true;
  }
  function edit(note?: Note, insert = false) {
    if (!leave()) return;
    setDetail(true);
    setDraft(
      note ?? {
        id: crypto.randomUUID(),
        updated: 0,
        title: "",
        body: insert ? tuning + "\n\n" : "",
      },
    );
    requestAnimationFrame(() => {
      if (note) editor.current?.focus();
      else title.current?.focus();
    });
  }
  function insertTuning() {
    const target = editor.current;
    if (!target || !draft) return;
    const { selectionStart: start, selectionEnd: end } = target;
    const before = draft.body.slice(0, start),
      after = draft.body.slice(end);
    const text = (/\S$/.test(before) ? " " : "") + tuning;
    setDraft({
      ...draft,
      body: before + text + (/^\S/.test(after) ? " " : "") + after,
    });
    target.focus();
    requestAnimationFrame(() =>
      target.setSelectionRange(start + text.length, start + text.length),
    );
  }
  async function persist(note: Note, remove = false) {
    if (saving || loading) return;
    if (!note.title.trim()) {
      setError("Give this note a title before saving.");
      title.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const saved = await writeNote(note, remove);
      const others = notes.filter((n) => n.id !== note.id);
      setNotes(remove ? others : [saved, ...others]);
      setSelected(remove ? (others[0]?.id ?? "") : saved.id);
      setDetail(!remove);
      setQuery("");
      reset();
    } catch (e) {
      setError(
        "Could not " +
          (remove ? "delete" : "save") +
          " the note. " +
          message(e),
      );
    } finally {
      setSaving(false);
    }
  }
  async function transferNotes(file?: File) {
    if (loading || saving || draft || deleting) return;
    setSaving(true);
    setError("");
    setBackupStatus("");
    try {
      if (!file) {
        // Include filtered-out notes and changes saved by other tabs.
        const all = await readNotes();
        download(
          new Blob([exportBackup(all)], { type: "application/json" }),
          `spectrum-notes-${new Date().toISOString().slice(0, 10)}.json`,
        );
        setBackupStatus(
          `Exported ${all.length} ${all.length === 1 ? "note" : "notes"}.`,
        );
        return;
      }
      const {
        notes: merged,
        added,
        skipped,
        copies,
      } = await importBackup(await file.text());
      setNotes(merged);
      setSelected((id) =>
        merged.some((n) => n.id === id) ? id : (merged[0]?.id ?? ""),
      );
      setQuery("");
      setBackupStatus(
        `${added} added · ${skipped} skipped` +
          (copies
            ? `. Kept both versions of ${copies} ${copies === 1 ? "note" : "notes"}.`
            : ""),
      );
    } catch (e) {
      setError(
        (file ? "Could not import notes. " : "Could not export notes. ") +
          message(e),
      );
    } finally {
      setSaving(false);
    }
  }
  async function tune(link: Tuning) {
    if (blocked || saving) return;
    setError("");
    setTuneFailed(false);
    try {
      if (await onTune(noteSettings(settings, link, receiver))) close();
      else setTuneFailed(true);
    } catch (e) {
      setError(message(e));
    }
  }

  const displayed = draft ?? current;
  function renderNote(n: Note) {
    return n.body.trim() ? (
      <NoteMarkdown
        body={n.body}
        decoder={n.decoder ?? settings.decoder}
        disabled={!!blocked || saving}
        onTune={tune}
      />
    ) : (
      <p className="note-muted">No text yet.</p>
    );
  }
  function close() {
    if (saving) return;
    // Close before unmount so the dialog returns focus to the launcher.
    dialog.current?.close();
    onDismiss();
  }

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
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (draft && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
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
            <button
              className="button primary"
              disabled={saving || loading}
              onClick={() => edit()}
            >
              <Plus size={17} />
              New note
            </button>
            <label className="note-search">
              <Search size={16} />
              <input
                type="search"
                aria-label="Search notes"
                placeholder="Search notes"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="notes-count">
              Notes <span>{matches.length}</span>
            </div>
            <div className="note-rows">
              {matches.map((n) => (
                <button
                  key={n.id}
                  className="note-row"
                  aria-current={
                    n.id === selected && (!draft || draft.id === n.id)
                      ? "true"
                      : undefined
                  }
                  disabled={saving}
                  onClick={() => {
                    if (leave()) {
                      setSelected(n.id);
                      setDetail(true);
                    }
                  }}
                >
                  <strong>{n.title}</strong>
                  <span>
                    {n.body
                      .trim()
                      .slice(0, 180)
                      .replace(/^#+\s+/gm, "")
                      .replace(/\*\*|\x60/g, "") || "Empty note"}
                  </span>
                  <small>
                    {date.format(n.updated)}
                    {n.decoder && <b>{decoderLabel(n.decoder)}</b>}
                  </small>
                </button>
              ))}
              {!matches.length && (
                <p className="note-muted">
                  {loading
                    ? "Loading notes…"
                    : notes.length
                      ? "No matching notes."
                      : "Your saved notes will appear here."}
                </p>
              )}
              {!loading && !notes.length && (
                <button
                  className="button notes-mobile-start"
                  disabled={saving}
                  onClick={() => edit(undefined, true)}
                >
                  <Radio size={16} />
                  Start with {tuning}
                </button>
              )}
            </div>
            <div className="notes-backup">
              <input
                hidden
                ref={backupInput}
                type="file"
                accept=".json,application/json"
                aria-label="Notes backup file"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void transferNotes(file);
                }}
              />
              <button
                className="button"
                aria-label="Import notes"
                title="Merge a JSON backup and keep existing notes"
                disabled={loading || saving || !!draft || deleting}
                onClick={() => backupInput.current?.click()}
              >
                <Upload size={15} /> Import
              </button>
              <button
                className="button"
                aria-label="Export all notes"
                title="Download all saved notes as JSON"
                disabled={
                  loading || saving || !!draft || deleting || !notes.length
                }
                onClick={() => void transferNotes()}
              >
                <Download size={15} /> Export all
              </button>
              {backupStatus && (
                <p role="status" className="note-muted">
                  {backupStatus}
                </p>
              )}
            </div>
          </nav>
          <section className="note-sheet" aria-label="Note">
            <button
              className="note-back"
              disabled={saving}
              onClick={() => {
                if (leave()) setDetail(false);
              }}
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
            {draft ? (
              <>
                <input
                  className="note-title"
                  ref={title}
                  value={draft.title}
                  disabled={saving}
                  placeholder="Note title"
                  aria-label="Note title"
                  onChange={(e) =>
                    setDraft({ ...draft, title: e.target.value })
                  }
                />
                <label className="note-decoder">
                  Default decoder
                  <select
                    value={draft.decoder ?? ""}
                    disabled={saving}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        decoder: (e.target.value || undefined) as
                          | DecoderId
                          | undefined,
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
                    <button
                      aria-pressed={preview}
                      onClick={() => setPreview(true)}
                    >
                      Preview
                    </button>
                  </div>
                  {!preview && (
                    <button
                      className="note-insert"
                      disabled={saving}
                      onClick={insertTuning}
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
                    onChange={(e) =>
                      setDraft({ ...draft, body: e.target.value })
                    }
                  />
                )}
                <p className="note-hint">
                  Frequencies like <code>461.15 MHz</code> use the default
                  decoder. Add a mode to override it, like{" "}
                  <code>162.425 MHz (NFM)</code>.
                </p>
                <div className="note-actions">
                  <span className="note-muted">
                    {dirty
                      ? "Unsaved changes"
                      : draft.updated
                        ? "Saved locally"
                        : "New note"}
                  </span>
                  <button
                    className="button"
                    disabled={saving}
                    onClick={() => {
                      if (leave()) setDetail(!!current);
                    }}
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
            ) : current ? (
              <>
                <div className="note-actions">
                  <span className="note-muted">
                    {timestamp.format(current.updated)}
                  </span>
                  <button
                    className="icon-button"
                    aria-label="Download Markdown"
                    title="Download Markdown"
                    onClick={() =>
                      download(
                        new Blob(
                          ["# " + current.title + "\n\n" + current.body],
                          { type: "text/markdown;charset=utf-8" },
                        ),
                        current.title.replace(/[\\/:*?"<>|]/g, "-") + ".md",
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
                    {current.decoder
                      ? "Default decoder"
                      : "Current decoder"} ·{" "}
                    {decoderLabel(current.decoder ?? settings.decoder)}
                  </div>
                  {renderNote(current)}
                </div>
              </>
            ) : (
              !loading && (
                <div className="notes-empty">
                  <FileText size={36} strokeWidth={1.4} />
                  <h3>Start a listening log</h3>
                  <p>
                    Keep station details, signal reports and tuning links
                    together. Write in Markdown and click a frequency to tune.
                  </p>
                  <button
                    className="button"
                    disabled={saving}
                    onClick={() => edit(undefined, true)}
                  >
                    <Radio size={17} /> Start with {tuning}
                  </button>
                </div>
              )
            )}
          </section>
        </div>
      </div>
    </dialog>
  );
}
