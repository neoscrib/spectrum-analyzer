import {useEffect, useRef, useState} from "react";
import {
  LibraryBig,
  X,
  Download,
  Paperclip,
  Play,
  Trash2,
  NotebookPen,
  Upload,
  Search,
  Pencil
} from "lucide-react";
import type {Asset, Note, NoteTarget} from "./db";
import {
  assetFile,
  canStoreFiles,
  describeAsset,
  removeAsset,
  storageError,
  storageSpace,
  uploadFile
} from "./storage";
import {fileSize, isPicture, referencedIds} from "./links";
import {Media} from "./Media";
import {downloadBlob} from "../recording/storage";
import {supportsReplay} from "./replay";
import {metadataName} from "../recording/model";
import {readNotebook} from "../notes/store";
import {assetTitle, assetStats, recordingNote} from "./report";
import {decoderLabel} from "../notes/tuning";
import "./library.css";

interface Props {
  focusId?: string;
  blocked?: boolean;
  playing?: string;
  onClose: () => void;
  onReplay?: (item: Asset, spectrum: boolean) => Promise<void>;
  onNote?: (target: NoteTarget) => void;
  onAttach?: (item: Asset) => void;
}
export default function Library({
  focusId,
  blocked,
  playing,
  onClose,
  onReplay,
  onNote,
  onAttach
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Asset[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState(focusId || "");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(true);
  const [space, setSpace] =
    useState<Awaited<ReturnType<typeof storageSpace>>>();
  const [persistent, setPersistent] = useState(false);
  const [edit, setEdit] = useState("");
  const [description, setDescription] = useState("");
  async function refresh() {
    const data = await readNotebook();
    setItems(data.assets.sort((a, b) => b.created - a.created));
    setNotes(data.notes);
    setSpace(await storageSpace().catch(() => undefined));
    setPersistent(
      (await navigator.storage?.persisted?.().catch(() => false)) ?? false
    );
    return data;
  }
  async function run(action: () => Promise<void>) {
    setWorking(true);
    setError("");
    setStatus("");
    try {
      await action();
    } catch (e) {
      setError(storageError(e));
    } finally {
      setWorking(false);
    }
  }
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    setSelected(focusId || "");
    void run(async () => {
      const data = await refresh();
      if (focusId && !data.assets.some((i) => i.id === focusId)) {
        setError("This file is missing from this device.");
      }
    });
    const saved = () => void refresh().catch((e) => setError(storageError(e)));
    window.addEventListener("spectrum-recorded", saved);
    return () => {
      window.removeEventListener("spectrum-recorded", saved);
      el.close();
    };
  }, [focusId]);
  const matches = items.filter((item) => {
    const matchesType = () => {
      if (filter === "iq") {
        return item.recording;
      }
      if (filter === "audio") {
        return item.type.startsWith("audio/");
      }
      return !item.recording && !item.type.startsWith("audio/");
    };
    return (
      (!selected || item.id === selected) &&
      (filter === "all" || matchesType()) &&
      [
        item.name,
        assetTitle(item),
        item.description,
        item.recording?.info.startedAt,
        item.recording?.info.settings.decoder
      ].some((v) => v?.toLowerCase().includes(query.trim().toLowerCase()))
    );
  });
  const links = new Map<string, Note[]>();
  for (const n of notes) {
    for (const id of referencedIds(n)) {
      const group = links.get(id) ?? [];
      group.push(n);
      links.set(id, group);
    }
  }
  function reset() {
    setQuery("");
    setFilter("all");
    setSelected("");
    setError("");
  }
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
          <div className="library-space">
            <div>
              <strong>
                On this device ·{" "}
                {fileSize(items.reduce((total, f) => total + f.size, 0))}
              </strong>
              <p>
                {space
                  ? fileSize(space.available) +
                    " estimated site space remaining. "
                  : ""}
                {persistent ? "Persistent storage granted. " : ""}Clearing site
                data removes local files and notes.
              </p>
            </div>
            {!persistent && navigator.storage?.persist && (
              <button
                className="button"
                disabled={working}
                onClick={() =>
                  void run(async () => {
                    const ok = await navigator.storage.persist();
                    setPersistent(ok);
                    if (!ok) {
                      setStatus(
                        "Persistence wasn’t granted. Export important files for safekeeping."
                      );
                    }
                  })
                }
              >
                Request persistence
              </button>
            )}
          </div>
          <div className="library-tools">
            <label>
              <Search size={15} />
              <input
                type="search"
                placeholder="Search files and descriptions"
                aria-label="Search library"
                value={query}
                onChange={(e) => {
                  setSelected("");
                  setQuery(e.target.value);
                }}
              />
            </label>
            <select
              aria-label="Filter library"
              value={filter}
              onChange={(e) => {
                setSelected("");
                setFilter(e.target.value);
              }}
            >
              <option value="all">All files</option>
              <option value="audio">Audio</option>
              <option value="iq">IQ recordings</option>
              <option value="files">Other files</option>
            </select>
            <input
              hidden
              type="file"
              multiple
              aria-label="Library upload"
              ref={upload}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length) {
                  void run(async () => {
                    reset();
                    try {
                      for (const file of files) {
                        setStatus("Saving " + file.name + "…");
                        await uploadFile(file);
                      }
                    } finally {
                      setStatus("");
                      await refresh();
                    }
                  });
                }
              }}
            />
            <button
              className="button"
              disabled={working || !canStoreFiles()}
              onClick={() => upload.current?.click()}
            >
              <Upload size={15} /> Add files
            </button>
          </div>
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
            const rec = item.recording;
            const info = rec?.info ?? item.audio?.info;
            const linked = links.get(item.id) ?? [];
            const picture = isPicture(item);
            const playable = rec && supportsReplay(rec.info);
            return (
              <article key={item.id} className="library-item">
                <div className="library-title">
                  <h3>{assetTitle(item)}</h3>
                  <time>{new Date(item.created).toLocaleString()}</time>
                </div>
                <p>
                  {info && (info.source === "test" || info.receiver?.generated)
                    ? "Generated · "
                    : ""}
                  {assetStats(item)}
                </p>
                {info && <p className="library-filename">{item.name}</p>}
                {edit === item.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(async () => {
                        await describeAsset(item.id, description);
                        setEdit("");
                        await refresh();
                      });
                    }}
                  >
                    <input
                      value={description}
                      aria-label="File description"
                      autoFocus
                      onChange={(e) => setDescription(e.target.value)}
                    />
                    <button className="button" disabled={working}>
                      Save
                    </button>
                    <button
                      type="button"
                      className="button"
                      onClick={() => setEdit("")}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    className="library-link"
                    onClick={() => {
                      setEdit(item.id);
                      setDescription(item.description ?? "");
                    }}
                  >
                    <Pencil size={12} /> {item.description || "Add description"}
                  </button>
                )}
                {(picture || item.type.startsWith("audio/")) && (
                  <Preview item={item} expanded={!!selected} />
                )}
                <div className="library-actions">
                  {onAttach && (
                    <button
                      className="button primary"
                      disabled={working}
                      onClick={() => onAttach(item)}
                    >
                      <Paperclip size={14} /> Attach
                    </button>
                  )}
                  {rec && onReplay && (
                    <>
                      {playable && (
                        <button
                          className="button primary"
                          disabled={working || blocked}
                          onClick={() => void run(() => onReplay(item, false))}
                        >
                          <Play size={14} /> Replay{" "}
                          {decoderLabel(rec.info.settings.decoder)}
                        </button>
                      )}
                      <button
                        className="button"
                        disabled={working || blocked}
                        onClick={() => void run(() => onReplay(item, true))}
                      >
                        Replay spectrum
                      </button>
                    </>
                  )}
                  {onNote && (
                    <button
                      className="button"
                      disabled={working}
                      onClick={() => onNote(recordingNote(item))}
                    >
                      <NotebookPen size={14} /> New note
                    </button>
                  )}
                  <button
                    className="button"
                    disabled={working}
                    onClick={() =>
                      void run(async () =>
                        downloadBlob(item.name, await assetFile(item))
                      )
                    }
                  >
                    <Download size={14} />
                    {rec ? "Export IQ" : "Download"}
                  </button>
                  {rec && (
                    <button
                      className="button"
                      onClick={() =>
                        downloadBlob(
                          metadataName(item.name),
                          new Blob([rec.metadata], {
                            type: "application/json"
                          })
                        )
                      }
                    >
                      SigMF
                    </button>
                  )}
                  {!onAttach && !focusId && (
                    <button
                      className="icon-button"
                      disabled={
                        working || !!linked.length || playing === item.name
                      }
                      title={
                        linked.length
                          ? "Remove note references before deleting"
                          : "Delete file"
                      }
                      aria-label={"Delete " + item.name}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Permanently delete " +
                              item.name +
                              " from the library?"
                          )
                        ) {
                          void run(async () => {
                            await removeAsset(item);
                            reset();
                            await refresh();
                          });
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
                {rec && onReplay && blocked && (
                  <p>Stop the current source before replaying.</p>
                )}
                {linked.length > 0 && (
                  <div className="library-links">
                    Used in{" "}
                    {linked.map((note) =>
                      onNote ? (
                        <button
                          className="library-link"
                          key={note.id}
                          onClick={() => onNote({id: note.id})}
                        >
                          {note.title}
                        </button>
                      ) : (
                        <span key={note.id}>{note.title}</span>
                      )
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </dialog>
  );
}
function Preview({item, expanded}: {item: Asset; expanded: boolean}) {
  const [open, setOpen] = useState(expanded);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Preview</summary>
      {open && <Media item={item} />}
    </details>
  );
}
