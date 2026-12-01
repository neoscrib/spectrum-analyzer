import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  mergeRadioAliases,
  radioAliasResolver,
  validRadioId,
  type RadioAlias,
} from "../armer/radio-aliases";

const RadioAliases = createContext<{
  resolve: (id: number) => RadioAlias | undefined;
  edit: (id: number) => void;
} | null>(null);

export function ArmerRadioAliasProvider({
  aliases,
  onChange,
  children,
}: {
  aliases: RadioAlias[];
  onChange: (aliases: RadioAlias[]) => void;
  children: ReactNode;
}) {
  const resolve = useMemo(() => radioAliasResolver(aliases), [aliases]);
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <RadioAliases.Provider value={{ resolve, edit: setEditing }}>
      {children}
      {editing !== null &&
        createPortal(
          <RadioAliasDialog
            key={editing}
            id={editing}
            aliases={aliases}
            onChange={onChange}
            onClose={() => setEditing(null)}
          />,
          document.body,
        )}
    </RadioAliases.Provider>
  );
}

/** Keep the numeric ID visible: names can change, the received address cannot. */
export function ArmerRadioId({ id }: { id: number }) {
  const context = useContext(RadioAliases);
  if (!validRadioId(id)) return <>—</>;
  const name = context?.resolve(id)?.name;
  if (!context) return <>{id}</>;
  return (
    <button
      type="button"
      className="armer-radio-id"
      aria-label={`Edit alias for radio ${id}`}
      title={`Edit alias for radio ${id}`}
      onClick={() => context.edit(id)}
    >
      {name && <span className="armer-radio-name">{name}</span>}
      <span className={name ? "armer-radio-number" : undefined}>{id}</span>
    </button>
  );
}

function RadioAliasDialog({
  id,
  aliases,
  onChange,
  onClose,
}: {
  id: number;
  aliases: RadioAlias[];
  onChange: (aliases: RadioAlias[]) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const titleId = useId(),
    nameId = useId(),
    groupId = useId();
  const original = radioAliasResolver(aliases)(id);
  const exact = aliases.some(
    (a) => a.id === id && (a.max === undefined || a.max === id),
  );
  const [name, setName] = useState(original?.name ?? "");
  const [group, setGroup] = useState(original?.group ?? "");
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
    nameInput.current?.focus();
  }, []);
  const save = () => {
    if (!name.trim()) {
      setError("Enter an alias, or remove the existing alias.");
      return;
    }
    try {
      onChange(
        mergeRadioAliases(aliases, [
          { id, name: name.trim(), group: group.trim() },
        ]),
      );
      dialog.current?.close();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <dialog
      ref={dialog}
      className="app-access-dialog armer-radio-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          dialog.current?.close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="app-access-heading">
          <h2 id={titleId}>Edit radio alias</h2>
          <button
            className="icon-button"
            type="button"
            aria-label="Close radio alias editor"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <p>
          Radio ID <strong>{id}</strong>
        </p>
        <label htmlFor={nameId}>Radio alias</label>
        <input
          ref={nameInput}
          id={nameId}
          value={name}
          maxLength={240}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
            setError("");
          }}
        />
        <label htmlFor={groupId}>Radio group (optional)</label>
        <input
          id={groupId}
          value={group}
          maxLength={240}
          autoComplete="off"
          onChange={(event) => setGroup(event.target.value)}
        />
        {original?.max !== undefined &&
          original.max > original.id &&
          !exact && (
            <p className="caption">
              Inherited from radio IDs {original.id}–{original.max}. Saving
              creates an alias for radio {id}.
            </p>
          )}
        <p className="caption">
          Saved in this browser and included in SDRTrunk XML exports.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="armer-radio-dialog-actions">
          {exact && (
            <button
              type="button"
              onClick={() => {
                onChange(
                  aliases.filter(
                    (a) =>
                      !(a.id === id && (a.max === undefined || a.max === id)),
                  ),
                );
                dialog.current?.close();
              }}
            >
              Remove alias
            </button>
          )}
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Save alias
          </button>
        </div>
      </form>
    </dialog>
  );
}
