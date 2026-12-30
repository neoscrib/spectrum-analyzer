import {useRef, useState} from "react";
import {Download, Upload} from "lucide-react";
import {download} from "../meteor/iq";
import {notebookDownload} from "./bundle";
import {fileSize} from "../library/links";
import {importBackup, readNotebook} from "./store";
import {message, type useNotebook} from "./useNotebook";

interface INoteBackupProps {
  book: Pick<
    ReturnType<typeof useNotebook>,
    | "loading"
    | "saving"
    | "draft"
    | "deleting"
    | "setSaving"
    | "setError"
    | "setBackupStatus"
    | "linked"
    | "setNotes"
    | "setFolders"
    | "setItems"
    | "setSelected"
    | "folder"
    | "setQuery"
    | "notes"
    | "folders"
    | "backupStatus"
  >;
}

export const NoteBackup: React.FC<INoteBackupProps> = ({book}) => {
  const {
    loading,
    saving,
    draft,
    deleting,
    setSaving,
    setError,
    setBackupStatus,
    linked,
    setNotes,
    setFolders,
    setItems,
    setSelected,
    folder,
    setQuery,
    notes,
    folders,
    backupStatus
  } = book;
  const backupInput = useRef<HTMLInputElement>(null);
  const [includeFiles, setIncludeFiles] = useState(false);
  const transferNotes = async (file?: File) => {
    if (loading || saving || draft || deleting) {
      return;
    }
    setSaving(true);
    setError("");
    setBackupStatus("");
    try {
      if (!file) {
        // Include filtered-out notes and changes saved by other tabs.
        const {notes: all, folders: dirs, assets: files} = await readNotebook();
        const {blob, extension} = await notebookDownload(
          all,
          dirs,
          files,
          includeFiles
        );
        download(
          blob,
          `spectrum-notes-${new Date().toISOString().slice(0, 10)}.${extension}`
        );
        setBackupStatus(
          `Exported ${all.length} ${all.length === 1 ? "note" : "notes"}.` +
            (!includeFiles && linked.length ? " File links only." : "")
        );
        return;
      }
      const {restored, added, skipped, copies} = await importBackup(file);
      const {
        notes: merged,
        folders: dirs,
        assets: files
      } = await readNotebook();
      setNotes(merged);
      setFolders(dirs);
      setItems(files);
      setSelected((id) =>
        merged.some((n) => n.id === id)
          ? id
          : (merged.find((n) => (n.folder ?? "") === folder)?.id ?? "")
      );
      setQuery("");
      setBackupStatus(
        `${added} added · ${skipped} skipped` +
          (restored ? ` · ${restored} files restored` : "") +
          (copies
            ? `. Kept both versions of ${copies} ${copies === 1 ? "note" : "notes"}.`
            : "")
      );
    } catch (e) {
      setError(
        (file ? "Could not import notes. " : "Could not export notes. ") +
          message(e)
      );
    } finally {
      setSaving(false);
    }
  };

  return (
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
          if (file) {
            void transferNotes(file);
          }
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
  );
};
