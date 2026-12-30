import {useEffect, useRef, useState, useMemo} from "react";
import {linkedFiles} from "./bundle";
import {readNotebook, writeNote, changeFolder, type Note} from "./store";
import {parentFolder, folderPath} from "./folders";
import type {Asset} from "../library/db";
import {uploadFile, storageError} from "../library/storage";
import {noteSettings, tuningText, type Tuning} from "./tuning";
import type {NotebookState, NotebookOptions} from "./notebook-types";
import type {ConfirmationRequest} from "../components/ConfirmationDialog";

export const message = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

export const useNotebook = ({
  open,
  target,
  settings,
  blocked,
  onTune,
  receiver,
  onDismiss
}: NotebookOptions): NotebookState => {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [folder, setFolder] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  const [folderEdit, setFolderEdit] = useState<"new" | "move">();
  const [path, setPath] = useState("");
  const [items, setItems] = useState<Asset[]>([]);
  const assets = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const linked = useMemo(() => linkedFiles(notes, items), [notes, items]);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState(false);
  const [draft, setDraft] = useState<Note>();
  const [preview, setPreview] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmation, setConfirmation] = useState<ConfirmationRequest>();
  const [error, setError] = useState("");
  const [backupStatus, setBackupStatus] = useState("");
  const [tuneFailed, setTuneFailed] = useState(false);
  const current = notes.find((n) => n.id === selected);
  const dirty =
    draft &&
    (draft.updated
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
    if (!open) {
      return;
    }
    const panel = dialog.current;
    if (!panel) {
      return;
    }
    panel.showModal();
    let active = true;
    setLoading(true);
    setBackupStatus("");
    setDeleting(false);
    setTuneFailed(false);
    setError("");
    setFolderEdit(undefined);
    void readNotebook()
      .then(({notes: rows, folders: dirs, assets: files}) => {
        if (!active) {
          return;
        }
        setNotes(rows);
        setItems(files);
        setFolders(dirs);
        if (target) {
          leave(() => {
            setQuery("");
            setDetail(true);
            if ("id" in target) {
              setSelected(target.id);
              setFolder(rows.find((n) => n.id === target.id)?.folder ?? "");
            } else {
              setDraft({...target, id: crypto.randomUUID(), updated: 0});
              setFolder(
                target.folder && dirs.includes(target.folder)
                  ? target.folder
                  : ""
              );
            }
          }, "Opening this note will discard your unsaved changes.");
          return;
        }
        const location = dirs.includes(folder) ? folder : "";
        setFolder(location);
        setSelected((id) =>
          rows.some((n) => n.id === id)
            ? id
            : (rows.find((n) => (n.folder ?? "") === location)?.id ?? "")
        );
      })
      .catch((e) => {
        if (active) {
          setError("Could not load local notes. " + message(e));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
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
      setConfirmation(undefined);
      panel.close();
    };
  }, [open, target]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const tuning = tuningText(settings);
  const navigate = (path: string, rows = notes) =>
    leave(() => {
      setFolder(path);
      setQuery("");
      setDetail(false);
      setSelected(rows.find((n) => (n.folder ?? "") === path)?.id ?? "");
    });
  const saveFolder = async (remove: boolean) => {
    if (saving) {
      return;
    }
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
  };

  function reset() {
    setFolderEdit(undefined);
    setError("");
    setBackupStatus("");
    setTuneFailed(false);
    setDeleting(false);
    setPreview(false);
    setDraft(undefined);
  }
  function leave(
    proceed: () => void,
    warning = "Your unsaved edits to this note will be lost."
  ) {
    const discard = () => {
      reset();
      proceed();
    };
    if (!dirty) {
      discard();
      return;
    }
    setConfirmation({
      title: "Discard changes?",
      message: warning,
      action: "Discard changes",
      onConfirm: discard
    });
  }
  const edit = (note?: Note, insert = false) =>
    leave(() => {
      setDetail(true);
      setDraft(
        note ?? {
          id: crypto.randomUUID(),
          updated: 0,
          title: "",
          folder,
          body: insert ? tuning + "\n\n" : ""
        }
      );
    });
  const insertText = (value: string) => {
    const target = editor.current;
    if (!target || !draft) {
      return;
    }
    const {selectionStart: start, selectionEnd: end} = target;
    const before = draft.body.slice(0, start);
    const after = draft.body.slice(end);
    const text = (/\S$/.test(before) ? " " : "") + value;
    setDraft({
      ...draft,
      body: before + text + (/^\S/.test(after) ? " " : "") + after
    });
    target.focus();
    requestAnimationFrame(() =>
      target.setSelectionRange(start + text.length, start + text.length)
    );
  };
  const attach = (item: Asset) => {
    setItems((old) => [item, ...old.filter((a) => a.id !== item.id)]);
    setDraft(
      (old) =>
        old && {
          ...old,
          attachments: [...new Set([...(old.attachments ?? []), item.id])]
        }
    );
  };
  const addFiles = async (files: File[]) => {
    setError("");
    setSaving(true);
    try {
      for (const file of files) {
        attach(await uploadFile(file));
      }
    } catch (e) {
      setError(storageError(e));
    } finally {
      setSaving(false);
    }
  };
  async function persist(note: Note, remove = false) {
    if (saving || loading) {
      return;
    }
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
      if (!remove && location && !folders.includes(location)) {
        setFolders((await readNotebook()).folders);
      }
      setSelected(
        remove
          ? (others.find((n) => (n.folder ?? "") === location)?.id ?? "")
          : saved.id
      );
      setDetail(!remove);
      setQuery("");
      reset();
    } catch (e) {
      setError(
        "Could not " + (remove ? "delete" : "save") + " the note. " + message(e)
      );
    } finally {
      setSaving(false);
    }
  }
  const tune = async (link: Tuning) => {
    if (blocked || saving) {
      return;
    }
    setError("");
    setTuneFailed(false);
    try {
      if (await onTune(noteSettings(settings, link, receiver))) {
        close();
      } else {
        setTuneFailed(true);
      }
    } catch (e) {
      setError(message(e));
    }
  };
  function close() {
    if (saving) {
      return;
    }
    // Close before unmount so the dialog returns focus to the launcher.
    dialog.current?.close();
    onDismiss();
  }

  return {
    query,
    notes,
    folder,
    assets,
    folders,
    saving,
    setPicking,
    addFiles,
    insertText,
    setDraft,
    loading,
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
    setQuery,
    current,
    tune,
    title,
    preview,
    setPreview,
    setTuneFailed,
    tuning,
    editor,
    dirty,
    leave,
    confirmation,
    dismissConfirmation: () => setConfirmation(undefined),
    setDetail,
    persist,
    setDeleting,
    edit,
    dialog,
    close,
    picking,
    detail,
    error,
    setFolderEdit,
    setPath,
    folderEdit,
    manageFolder: (remove) => {
      if (!remove) {
        void saveFolder(false);
        return;
      }
      setConfirmation({
        title: "Delete empty folder?",
        message: `“${folder}” will be removed from your notebook.`,
        action: "Delete folder",
        onConfirm: () => void saveFolder(true)
      });
    },
    path,
    navigate,
    selected,
    setFolder,
    backupStatus,
    tuneFailed,
    attach
  };
};

export type {NotebookState} from "./notebook-types";
