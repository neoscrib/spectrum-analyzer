import {type ReplayFiles, useReplayFiles} from "../recording/useReplayFiles";
import type {NoteTarget} from "../library/db";

import {useState} from "react";

export interface WorkspaceState {
  help: boolean;
  setHelp: React.Dispatch<React.SetStateAction<boolean>>;
  notesOpen: boolean | null;
  setNotesOpen: React.Dispatch<React.SetStateAction<boolean | null>>;
  noteTarget: NoteTarget | undefined;
  setNoteTarget: React.Dispatch<React.SetStateAction<NoteTarget | undefined>>;
  libraryId: string | undefined;
  setLibraryId: React.Dispatch<React.SetStateAction<string | undefined>>;
  replayFiles: {
    files: ReplayFiles;
    update: (patch: Partial<ReplayFiles>) => void;
  };
  openNote: (target: NoteTarget) => void;
}

export const useWorkspace = (): WorkspaceState => {
  const [help, setHelp] = useState(false);
  // Load the editor on first open. Keep a draft when the drawer closes.
  const [notesOpen, setNotesOpen] = useState<boolean | null>(null);
  const [noteTarget, setNoteTarget] = useState<NoteTarget>();
  const [libraryId, setLibraryId] = useState<string>();
  const replayFiles = useReplayFiles();
  const openNote = (target: NoteTarget) => {
    setLibraryId(undefined);
    setNoteTarget(target);
    setNotesOpen(true);
  };

  return {
    help,
    setHelp,
    notesOpen,
    setNotesOpen,
    noteTarget,
    setNoteTarget,
    libraryId,
    setLibraryId,
    replayFiles,
    openNote
  };
};
