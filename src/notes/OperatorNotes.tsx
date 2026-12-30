import { useEffect, useRef, useState, useMemo } from "react";
import {
  ArrowLeft,
  Check,
  Download,
  FileText,
  Folder,
  FolderPlus,
  FolderOpen,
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
import { linkedFiles, notebookDownload } from "./bundle";
import { fileSize } from "../library/links";
import { NoteMarkdown } from "./Markdown";
import {
  importBackup,
  readNotebook,
  writeNote,
  changeFolder,
  type Note,
} from "./store";
import { parentFolder, folderName, folderPath } from "./folders";
import type { Asset, NoteTarget } from "../library/db";
import { uploadFile, storageError } from "../library/storage";
import Library from "../library/Library";
import { Attachments } from "./Attachments";
import { decoderLabel, noteSettings, tuningText, type Tuning } from "./tuning";
import "./notes.css";

interface Props {
  open: boolean;
  target?: NoteTarget;
  onBrowse: (id: string) => void;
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
  target,
  onBrowse,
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
  const [folder, setFolder] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  const [folderEdit, setFolderEdit] = useState<"new" | "move">();
  const [path, setPath] = useState("");
  const [items, setItems] = useState<Asset[]>([]);
  const assets = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const linked = useMemo(() => linkedFiles(notes, items), [notes, items]);
  const [includeFiles, setIncludeFiles] = useState(false);
  const [picking, setPicking] = useState(false);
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
        draft.decoder !== current?.decoder ||
        draft.folder !== current?.folder ||
        JSON.stringify(draft.attachments) !==
          JSON.stringify(current?.attachments)
      : !!draft.title ||
        !!draft.body ||
        !!draft.decoder ||
        !!draft.attachments?.length);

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
    setFolderEdit(undefined);
    void readNotebook()
      .then(({ notes: rows, folders: dirs, assets: files }) => {
        if (!active) return;
        setNotes(rows);
        setItems(files);
        setFolders(dirs);
        if (
          target &&
          (!dirty ||
            window.confirm("Discard your unsaved changes to open this note?"))
        ) {
          reset();
          setQuery("");
          setDetail(true);
          if ("id" in target) {
            setSelected(target.id);
            setFolder(rows.find((n) => n.id === target.id)?.folder ?? "");
          } else {
            setDraft({ ...target, id: crypto.randomUUID(), updated: 0 });
            setFolder(
              target.folder && dirs.includes(target.folder)
                ? target.folder
                : "",
            );
          }
          return;
        }
        const location = dirs.includes(folder) ? folder : "";
        setFolder(location);
        setSelected((id) =>
          rows.some((n) => n.id === id)
            ? id
            : (rows.find((n) => (n.folder ?? "") === location)?.id ?? ""),
        );
      })
      .catch((e) => {
        if (active) setError("Could not load local notes. " + message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const saved = () =>
      void readNotebook()
        .then((data) => {
          if (active) {
            setItems(data.assets);
            setFolders(data.folders);
            setNotes(data.notes);
          }
        })
        .catch((e) => setError(message(e)));
    window.addEventListener("spectrum-recorded", saved);
    return () => {
      window.removeEventListener("spectrum-recorded", saved);
      active = false;
      panel.close();
    };
  }, [open, target]);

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
  const matches = notes.filter((n) =>
    !filter
      ? (n.folder ?? "") === folder
      : [
          n.title,
          n.body,
          n.decoder,
          n.folder,
          ...(n.attachments ?? []).map((id) => assets.get(id)?.name),
        ].some((s) => s?.toLowerCase().includes(filter)),
  );
  const tuning = tuningText(settings);
  const subfolders = folders.filter((f) =>
    filter ? f.toLowerCase().includes(filter) : parentFolder(f) === folder,
  );
  function navigate(path: string, rows = notes) {
    if (!leave()) return;
    setFolder(path);
    setQuery("");
    setDetail(false);
    setSelected(rows.find((n) => (n.folder ?? "") === path)?.id ?? "");
  }
  async function manageFolder(remove = false) {
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      const from = remove || folderEdit === "move" ? folder : "";
      const to = remove ? "" : folderPath(path);
      await changeFolder(from, to);
      const data = await readNotebook();
      setFolders(data.folders);
      setNotes(data.notes);
      navigate(remove ? parentFolder(folder) : to, data.notes);
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setFolderEdit(undefined);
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
        folder,
        body: insert ? tuning + "\n\n" : "",
      },
    );
    requestAnimationFrame(() => {
      if (note) editor.current?.focus();
      else title.current?.focus();
    });
  }
  function insertText(value: string) {
    const target = editor.current;
    if (!target || !draft) return;
    const { selectionStart: start, selectionEnd: end } = target;
    const before = draft.body.slice(0, start),
      after = draft.body.slice(end);
    const text = (/\S$/.test(before) ? " " : "") + value;
    setDraft({
      ...draft,
      body: before + text + (/^\S/.test(after) ? " " : "") + after,
    });
    target.focus();
    requestAnimationFrame(() =>
      target.setSelectionRange(start + text.length, start + text.length),
    );
  }
  function attach(item: Asset) {
    setItems((old) => [item, ...old.filter((a) => a.id !== item.id)]);
    setDraft(
      (old) =>
        old && {
          ...old,
          attachments: [...new Set([...(old.attachments ?? []), item.id])],
        },
    );
  }
  async function addFiles(files: File[]) {
    setError("");
    setSaving(true);
    try {
      for (const file of files) attach(await uploadFile(file));
    } catch (e) {
      setError(storageError(e));
    } finally {
      setSaving(false);
    }
  }
  function attachments(note: Note, editing = false) {
    return (
      <Attachments
        ids={note.attachments ?? []}
        items={assets}
        editing={editing}
        disabled={saving}
        onBrowse={onBrowse}
        onLibrary={() => setPicking(true)}
        onFiles={addFiles}
        onInsert={insertText}
        onRemove={(id) =>
          setDraft({
            ...note,
            attachments: note.attachments?.filter((a) => a !== id),
          })
        }
      />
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
      const location = saved.folder ?? "";
      setFolder(location);
      if (!remove && location && !folders.includes(location))
        setFolders((await readNotebook()).folders);
      setSelected(
        remove
          ? (others.find((n) => (n.folder ?? "") === location)?.id ?? "")
          : saved.id,
      );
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
        const {
          notes: all,
          folders: dirs,
          assets: files,
        } = await readNotebook();
        const { blob, extension } = await notebookDownload(
          all,
          dirs,
          files,
          includeFiles,
        );
        download(
          blob,
          `spectrum-notes-${new Date().toISOString().slice(0, 10)}.${extension}`,
        );
        setBackupStatus(
          `Exported ${all.length} ${all.length === 1 ? "note" : "notes"}.` +
            (!includeFiles && linked.length ? " File links only." : ""),
        );
        return;
      }
      const { restored, added, skipped, copies } = await importBackup(file);
      const {
        notes: merged,
        folders: dirs,
        assets: files,
      } = await readNotebook();
      setNotes(merged);
      setFolders(dirs);
      setItems(files);
      setSelected((id) =>
        merged.some((n) => n.id === id)
          ? id
          : (merged.find((n) => (n.folder ?? "") === folder)?.id ?? ""),
      );
      setQuery("");
      setBackupStatus(
        `${added} added · ${skipped} skipped` +
          (restored ? ` · ${restored} files restored` : "") +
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
        assets={assets}
        onBrowse={onBrowse}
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
            <div className="note-new">
              <button
                className="button primary"
                disabled={saving || loading}
                onClick={() => edit()}
              >
                <Plus size={17} />
                New note
              </button>
              <button
                className="button"
                aria-label="New folder"
                title="New folder"
                disabled={!!draft || saving || loading}
                onClick={() => {
                  setFolderEdit("new");
                  setPath(folder ? folder + "/" : "");
                }}
              >
                <FolderPlus size={17} />
              </button>
            </div>
            <label className="note-search">
              <Search size={16} />
              <input
                type="search"
                aria-label="Search notes"
                placeholder="Search all notes"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            {folderEdit ? (
              <form
                className="note-path-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void manageFolder();
                }}
              >
                <label>
                  Folder path
                  <input
                    autoFocus
                    required
                    value={path}
                    onChange={(e) => setPath(e.target.value)}
                    placeholder="Meteor-M/2026"
                  />
                </label>
                <button className="button" disabled={saving}>
                  {folderEdit === "new" ? "Create" : "Move"}
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={saving}
                  onClick={() => {
                    setFolderEdit(undefined);
                    setError("");
                  }}
                >
                  Cancel
                </button>
              </form>
            ) : (
              folder && (
                <div className="note-path">
                  <button
                    title="Back to parent folder"
                    aria-label="Parent folder"
                    disabled={saving}
                    onClick={() => navigate(parentFolder(folder))}
                  >
                    <ArrowLeft size={15} />
                  </button>
                  <button
                    className="note-path-name"
                    title="Back to top level"
                    disabled={saving}
                    onClick={() => navigate("")}
                  >
                    {folder}
                  </button>
                  <button
                    title="Rename or move folder"
                    aria-label="Rename or move folder"
                    disabled={!!draft || saving}
                    onClick={() => {
                      setFolderEdit("move");
                      setPath(folder);
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    title="Delete empty folder"
                    aria-label="Delete empty folder"
                    disabled={saving || !!draft}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Delete the empty folder " + folder + "?",
                        )
                      )
                        void manageFolder(true);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )
            )}
            <div className="notes-count">
              {filter ? "Results" : "Notes"} <span>{matches.length}</span>
            </div>
            <div className="note-rows">
              {subfolders.map((dir) => (
                <button
                  key={dir}
                  className="note-folder"
                  disabled={saving}
                  onClick={() => navigate(dir)}
                >
                  <Folder size={16} />
                  <span>{filter ? dir : folderName(dir)}</span>
                </button>
              ))}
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
                      setFolder(n.folder ?? "");
                      setSelected(n.id);
                      setDetail(true);
                    }
                  }}
                >
                  <strong>{n.title}</strong>
                  <span>
                    {n.body
                      .replace(/\]\(attachment:[a-f0-9-]+\)/g, "]")
                      .trim()
                      .slice(0, 180)
                      .replace(/^#+\s+/gm, "")
                      .replace(/\*\*|\x60/g, "") || "Empty note"}
                  </span>
                  <small>
                    {filter && n.folder ? n.folder : date.format(n.updated)}
                    {n.decoder && <b>{decoderLabel(n.decoder)}</b>}
                  </small>
                </button>
              ))}
              {!matches.length && !subfolders.length && (
                <p className="note-muted">
                  {loading
                    ? "Loading notes…"
                    : filter
                      ? "No matching notes."
                      : folder
                        ? "This folder is empty."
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
              {linked.length > 0 && (
                <label className="note-muted">
                  <input
                    type="checkbox"
                    disabled={saving}
                    checked={includeFiles}
                    onChange={(e) => setIncludeFiles(e.target.checked)}
                  />{" "}
                  Include linked files (
                  {fileSize(linked.reduce((total, f) => total + f.size, 0))})
                </label>
              )}
              <input
                hidden
                ref={backupInput}
                type="file"
                accept=".json,.sdrnotes,application/json,application/octet-stream"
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
                title="Merge a notebook backup and keep existing notes"
                disabled={loading || saving || !!draft || deleting}
                onClick={() => backupInput.current?.click()}
              >
                <Upload size={15} /> Import
              </button>
              <button
                className="button"
                aria-label="Export all notes"
                title="Download all saved notes and folders"
                disabled={
                  loading ||
                  saving ||
                  !!draft ||
                  deleting ||
                  (!notes.length && !folders.length)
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
                <div className="note-properties">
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
                  <label className="note-decoder">
                    <FolderOpen size={15} /> Folder
                    <input
                      list="note-folders"
                      placeholder="Top level"
                      value={draft.folder ?? ""}
                      disabled={saving}
                      onChange={(e) =>
                        setDraft({ ...draft, folder: e.target.value })
                      }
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
                {!preview ? attachments(draft, true) : attachments(draft)}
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
                  {attachments(current)}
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
      {picking && (
        <Library
          onClose={() => setPicking(false)}
          onAttach={(item) => {
            attach(item);
            setPicking(false);
          }}
        />
      )}
    </dialog>
  );
}
