import {useEffect, useRef, useState} from "react";
import type {Asset, Note} from "./db";
import {removeAsset, storageError, storageSpace} from "./storage";
import type {ConfirmationRequest} from "../components/ConfirmationDialog";
import {referencedIds} from "./links";
import {readNotebook} from "../notes/store";
import {assetTitle} from "./report";

export interface LibraryState {
  modal: React.RefObject<HTMLDialogElement | null>;
  working: boolean;
  confirmation: ConfirmationRequest | undefined;
  dismissConfirmation: () => void;
  requestDelete: (item: Asset) => void;
  items: Asset[];
  space: {usage: number; quota: number; available: number} | undefined;
  persistent: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  setPersistent: React.Dispatch<React.SetStateAction<boolean>>;
  setStatus: React.Dispatch<React.SetStateAction<string>>;
  query: string;
  setSelected: React.Dispatch<React.SetStateAction<string>>;
  setQuery: React.Dispatch<React.SetStateAction<string>>;
  filter: string;
  setFilter: React.Dispatch<React.SetStateAction<string>>;
  upload: React.RefObject<HTMLInputElement | null>;
  reset: () => void;
  refresh: () => Promise<{notes: Note[]; folders: string[]; assets: Asset[]}>;
  selected: string;
  status: string;
  error: string;
  matches: Asset[];
  links: Map<string, Note[]>;
  edit: string;
  description: string;
  setEdit: React.Dispatch<React.SetStateAction<string>>;
  setDescription: React.Dispatch<React.SetStateAction<string>>;
}

interface LibraryOptions {
  focusId: string | undefined;
}

export const useLibrary = ({focusId}: LibraryOptions): LibraryState => {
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
  const [confirmation, setConfirmation] = useState<ConfirmationRequest>();
  const [space, setSpace] =
    useState<Awaited<ReturnType<typeof storageSpace>>>();
  const [persistent, setPersistent] = useState(false);
  const [edit, setEdit] = useState("");
  const [description, setDescription] = useState("");
  const refresh = async () => {
    const data = await readNotebook();
    setItems(data.assets.sort((a, b) => b.created - a.created));
    setNotes(data.notes);
    setSpace(await storageSpace().catch(() => undefined));
    setPersistent(
      (await navigator.storage?.persisted?.().catch(() => false)) ?? false
    );
    return data;
  };
  const run = async (action: () => Promise<void>) => {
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
  };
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
  const reset = () => {
    setQuery("");
    setFilter("all");
    setSelected("");
    setError("");
  };
  const requestDelete = (item: Asset) => {
    setConfirmation({
      title: "Delete file?",
      message: `“${item.name}” will be permanently removed from this device’s library.`,
      action: "Delete file",
      onConfirm: () =>
        void run(async () => {
          await removeAsset(item);
          reset();
          await refresh();
        })
    });
  };

  return {
    modal,
    confirmation,
    dismissConfirmation: () => setConfirmation(undefined),
    requestDelete,
    working,
    items,
    space,
    persistent,
    run,
    setPersistent,
    setStatus,
    query,
    setSelected,
    setQuery,
    filter,
    setFilter,
    upload,
    reset,
    refresh,
    selected,
    status,
    error,
    matches,
    links,
    edit,
    description,
    setEdit,
    setDescription
  };
};
