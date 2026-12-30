import type {Note} from "./store";
import {ArrowLeft, Pencil, Trash2} from "lucide-react";
import {parentFolder} from "./folders";

interface IFolderPathProps {
  folderEdit: "move" | "new" | undefined;
  manageFolder: (remove?: boolean) => Promise<void>;
  path: string;
  setPath: React.Dispatch<React.SetStateAction<string>>;
  saving: boolean;
  setFolderEdit: React.Dispatch<
    React.SetStateAction<"move" | "new" | undefined>
  >;
  setError: React.Dispatch<React.SetStateAction<string>>;
  folder: string;
  navigate: (path: string, rows?: Note[]) => void;
  draft: Note | undefined;
}

export const FolderPath: React.FC<IFolderPathProps> = ({
  folderEdit,
  manageFolder,
  path,
  setPath,
  saving,
  setFolderEdit,
  setError,
  folder,
  navigate,
  draft
}) => {
  return (
    <>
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
                if (window.confirm("Delete the empty folder " + folder + "?")) {
                  void manageFolder(true);
                }
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )
      )}
    </>
  );
};
