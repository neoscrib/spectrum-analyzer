import {Paperclip, LibraryBig, FileDown, Image, Link, X} from "lucide-react";
import {useRef} from "react";
import {assetMarkdown, fileSize, isPicture} from "../library/links";
import type {Asset} from "../library/db";
import {canStoreFiles} from "../library/storage";

interface IAttachmentsProps {
  ids: string[];
  items: Map<string, Asset>;
  onBrowse: (id: string) => void;
  editing: boolean;
  disabled: boolean;
  onRemove: (id: string) => void;
  onInsert: (markdown: string) => void;
  onFiles: (files: File[]) => void;
  onLibrary: () => void;
}

export const Attachments: React.FC<IAttachmentsProps> = ({
  ids,
  items,
  onBrowse,
  editing,
  disabled,
  onRemove,
  onInsert,
  onFiles,
  onLibrary
}) => {
  const input = useRef<HTMLInputElement>(null);
  if (!editing && !ids.length) {
    return null;
  }

  return (
    <div className="note-files">
      <div className="note-files-heading">
        <strong>Attachments{ids.length ? " · " + ids.length : ""}</strong>
        {editing && (
          <>
            <input
              hidden
              type="file"
              multiple
              ref={input}
              aria-label="Attach files"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length) {
                  onFiles(files);
                }
              }}
            />
            <button
              disabled={disabled || !canStoreFiles()}
              onClick={() => input.current?.click()}
            >
              <Paperclip size={14} /> Add files
            </button>
            <button disabled={disabled} onClick={onLibrary}>
              <LibraryBig size={14} /> From library
            </button>
          </>
        )}
      </div>
      {ids.map((id) => {
        const asset = items.get(id);
        return (
          <div className="note-file" key={id}>
            {asset ? (
              <>
                <button
                  disabled={disabled}
                  title={"Open " + asset.name + " in library"}
                  className="note-file-name"
                  onClick={() => onBrowse(id)}
                >
                  <FileDown size={15} />
                  <span>{asset.name}</span>
                </button>
                <small>{fileSize(asset.size)}</small>
              </>
            ) : (
              <span className="note-muted">
                File missing · {id.slice(0, 8)}
              </span>
            )}
            {editing && asset && (
              <>
                <button
                  disabled={disabled}
                  title="Insert Markdown link"
                  aria-label={"Insert link to " + asset.name}
                  onClick={() => onInsert(assetMarkdown(asset, false))}
                >
                  <Link size={15} />
                </button>
                {isPicture(asset) && (
                  <button
                    disabled={disabled}
                    aria-label={"Embed " + asset.name}
                    title="Insert inline image"
                    onClick={() => onInsert(assetMarkdown(asset))}
                  >
                    <Image size={15} />
                  </button>
                )}
              </>
            )}
            {editing && (
              <button
                disabled={disabled}
                title="Detach from this list only"
                aria-label={"Detach " + (asset?.name ?? id)}
                onClick={() => onRemove(id)}
              >
                <X size={15} />
              </button>
            )}
          </div>
        );
      })}
      {editing && ids.length > 0 && (
        <small>
          Use the link or image icon to insert Markdown. Detaching keeps the
          file in your library.
        </small>
      )}
    </div>
  );
};
