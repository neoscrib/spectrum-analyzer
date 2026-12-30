import {
  Download,
  Paperclip,
  Play,
  Trash2,
  NotebookPen,
  Pencil
} from "lucide-react";
import type {Asset, NoteTarget} from "./db";
import {assetFile, describeAsset, removeAsset} from "./storage";
import {isPicture} from "./links";
import {downloadBlob} from "../recording/storage";
import {supportsReplay} from "./replay";
import {metadataName} from "../recording/model";
import {assetTitle, assetStats, recordingNote} from "./report";
import {decoderLabel} from "../notes/tuning";
import {AssetPreview} from "./AssetPreview";
import type {useLibrary} from "./useLibrary";

interface ILibraryItemProps {
  item: Asset;
  onAttach: ((item: Asset) => void) | undefined;
  onReplay: ((item: Asset, spectrum: boolean) => Promise<void>) | undefined;
  blocked: boolean | undefined;
  onNote: ((target: NoteTarget) => void) | undefined;
  focusId: string | undefined;
  playing: string | undefined;
  library: Pick<
    ReturnType<typeof useLibrary>,
    | "links"
    | "edit"
    | "run"
    | "description"
    | "setEdit"
    | "refresh"
    | "setDescription"
    | "working"
    | "selected"
    | "reset"
  >;
}

export const LibraryItem: React.FC<ILibraryItemProps> = ({
  item,
  onAttach,
  onReplay,
  blocked,
  onNote,
  focusId,
  playing,
  library
}) => {
  const {
    links,
    edit,
    run,
    description,
    setEdit,
    refresh,
    setDescription,
    working,
    selected,
    reset
  } = library;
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
          <button type="button" className="button" onClick={() => setEdit("")}>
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
        <AssetPreview item={item} expanded={!!selected} />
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
            void run(async () => downloadBlob(item.name, await assetFile(item)))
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
            disabled={working || !!linked.length || playing === item.name}
            title={
              linked.length
                ? "Remove note references before deleting"
                : "Delete file"
            }
            aria-label={"Delete " + item.name}
            onClick={() => {
              if (
                window.confirm(
                  "Permanently delete " + item.name + " from the library?"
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
};
