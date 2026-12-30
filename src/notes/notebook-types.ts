import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import type {Note} from "./store";
import type {Asset, NoteTarget} from "../library/db";
import type {Tuning} from "./tuning";
import type {ConfirmationRequest} from "../components/ConfirmationDialog";

export interface NotebookState {
  query: string;
  notes: Note[];
  folder: string;
  assets: Map<string, Asset>;
  folders: string[];
  saving: boolean;
  setPicking: React.Dispatch<React.SetStateAction<boolean>>;
  addFiles: (files: File[]) => Promise<void>;
  insertText: (value: string) => void;
  setDraft: React.Dispatch<React.SetStateAction<Note | undefined>>;
  loading: boolean;
  draft: Note | undefined;
  deleting: boolean;
  setSaving: React.Dispatch<React.SetStateAction<boolean>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setBackupStatus: React.Dispatch<React.SetStateAction<string>>;
  linked: Asset[];
  setNotes: React.Dispatch<React.SetStateAction<Note[]>>;
  setFolders: React.Dispatch<React.SetStateAction<string[]>>;
  setItems: React.Dispatch<React.SetStateAction<Asset[]>>;
  setSelected: React.Dispatch<React.SetStateAction<string>>;
  setQuery: React.Dispatch<React.SetStateAction<string>>;
  current: Note | undefined;
  tune: (link: Tuning) => Promise<void>;
  title: React.RefObject<HTMLInputElement | null>;
  preview: boolean;
  setPreview: React.Dispatch<React.SetStateAction<boolean>>;
  setTuneFailed: React.Dispatch<React.SetStateAction<boolean>>;
  tuning: string;
  editor: React.RefObject<HTMLTextAreaElement | null>;
  dirty: boolean | undefined;
  leave: (proceed: () => void) => void;
  confirmation: ConfirmationRequest | undefined;
  dismissConfirmation: () => void;
  setDetail: React.Dispatch<React.SetStateAction<boolean>>;
  persist: (note: Note, remove?: boolean) => Promise<void>;
  setDeleting: React.Dispatch<React.SetStateAction<boolean>>;
  edit: (note?: Note, insert?: boolean) => void;
  dialog: React.RefObject<HTMLDialogElement | null>;
  close: () => void;
  picking: boolean;
  detail: boolean;
  error: string;
  setFolderEdit: React.Dispatch<
    React.SetStateAction<"move" | "new" | undefined>
  >;
  setPath: React.Dispatch<React.SetStateAction<string>>;
  folderEdit: "move" | "new" | undefined;
  manageFolder: (remove?: boolean) => void;
  path: string;
  navigate: (path: string, rows?: Note[]) => void;
  selected: string;
  setFolder: React.Dispatch<React.SetStateAction<string>>;
  backupStatus: string;
  tuneFailed: boolean;
  attach: (item: Asset) => void;
}

export interface NotebookOptions {
  open: boolean;
  target: NoteTarget | undefined;
  settings: Settings;
  blocked: string | undefined;
  onTune: (s: Settings) => Promise<boolean>;
  receiver: ReceiverInfo;
  onDismiss: () => void;
}
