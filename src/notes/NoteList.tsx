import {Folder, FolderPlus, Plus, Radio, Search} from "lucide-react";
import {parentFolder, folderName} from "./folders";
import {decoderLabel} from "./tuning";
import type {useNotebook} from "./useNotebook";
import {date} from "./note-time";
import {FolderPath} from "./FolderPath";

interface INoteListProps {
  book: Pick<
    ReturnType<typeof useNotebook>,
    | "query"
    | "notes"
    | "folder"
    | "assets"
    | "folders"
    | "loading"
    | "saving"
    | "edit"
    | "draft"
    | "setFolderEdit"
    | "setPath"
    | "setQuery"
    | "folderEdit"
    | "manageFolder"
    | "path"
    | "setError"
    | "navigate"
    | "selected"
    | "leave"
    | "setFolder"
    | "setSelected"
    | "setDetail"
    | "tuning"
  >;
}

export const NoteList: React.FC<INoteListProps> = ({book}) => {
  const {
    query,
    notes,
    folder,
    assets,
    folders,
    loading,
    saving,
    edit,
    draft,
    setFolderEdit,
    setPath,
    setQuery,
    folderEdit,
    manageFolder,
    path,
    setError,
    navigate,
    selected,
    leave,
    setFolder,
    setSelected,
    setDetail,
    tuning
  } = book;
  const filter = query.trim().toLowerCase();
  const matches = notes.filter((n) =>
    !filter
      ? (n.folder ?? "") === folder
      : [
          n.title,
          n.body,
          n.decoder,
          n.folder,
          ...(n.attachments ?? []).map((id) => assets.get(id)?.name)
        ].some((s) => s?.toLowerCase().includes(filter))
  );
  const subfolders = folders.filter((f) =>
    filter ? f.toLowerCase().includes(filter) : parentFolder(f) === folder
  );
  const emptyMessage = () => {
    if (loading) {
      return "Loading notes…";
    }
    if (filter) {
      return "No matching notes.";
    }
    if (folder) {
      return "This folder is empty.";
    }
    return "Your saved notes will appear here.";
  };

  return (
    <>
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
      <FolderPath
        folderEdit={folderEdit}
        manageFolder={manageFolder}
        path={path}
        setPath={setPath}
        saving={saving}
        setFolderEdit={setFolderEdit}
        setError={setError}
        folder={folder}
        navigate={navigate}
        draft={draft}
      />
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
          <p className="note-muted">{emptyMessage()}</p>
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
    </>
  );
};
