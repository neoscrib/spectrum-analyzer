import {Upload, Search} from "lucide-react";
import {canStoreFiles, uploadFile} from "./storage";
import {fileSize} from "./links";
import type {useLibrary} from "./useLibrary";

interface ILibraryToolsProps {
  library: Pick<
    ReturnType<typeof useLibrary>,
    | "items"
    | "space"
    | "persistent"
    | "working"
    | "run"
    | "setPersistent"
    | "setStatus"
    | "query"
    | "setSelected"
    | "setQuery"
    | "filter"
    | "setFilter"
    | "upload"
    | "reset"
    | "refresh"
  >;
}

export const LibraryTools: React.FC<ILibraryToolsProps> = ({library}) => {
  const {
    items,
    space,
    persistent,
    working,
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
    refresh
  } = library;

  return (
    <>
      <div className="library-space">
        <div>
          <strong>
            On this device ·{" "}
            {fileSize(items.reduce((total, f) => total + f.size, 0))}
          </strong>
          <p>
            {space
              ? fileSize(space.available) + " estimated site space remaining. "
              : ""}
            {persistent ? "Persistent storage granted. " : ""}Clearing site data
            removes local files and notes.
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
    </>
  );
};
