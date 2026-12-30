import {useEffect, useId, useRef, useState} from "react";
import {X} from "lucide-react";
import {
  mergeRadioAliases,
  radioAliasResolver,
  type RadioAlias
} from "../p25/radio-aliases";

interface IRadioAliasDialogProps {
  id: number;
  aliases: RadioAlias[];
  onChange: (aliases: RadioAlias[]) => void;
  fleet: boolean;
  onClose: () => void;
}

export const RadioAliasDialog: React.FC<IRadioAliasDialogProps> = ({
  id,
  aliases,
  onChange,
  fleet,
  onClose
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const nameId = useId();
  const groupId = useId();
  const original = radioAliasResolver(aliases)(id);
  const exact = aliases.some(
    (a) => a.id === id && (a.max === undefined || a.max === id)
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
          {id, name: name.trim(), group: group.trim()}
        ])
      );
      dialog.current?.close();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <dialog
      ref={dialog}
      className="app-access-dialog p25-radio-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        ) {
          dialog.current?.close();
        }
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
          maxLength={fleet ? 64 : 240}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
            setError("");
          }}
        />
        {!fleet && (
          <>
            <label htmlFor={groupId}>Radio group (optional)</label>
            <input
              id={groupId}
              value={group}
              maxLength={240}
              autoComplete="off"
              onChange={(event) => setGroup(event.target.value)}
            />
          </>
        )}
        {original?.max !== undefined &&
          original.max > original.id &&
          !exact && (
            <p className="caption">
              Inherited from radio IDs {original.id}–{original.max}. Saving
              creates an alias for radio {id}.
            </p>
          )}
        <p className="caption">
          {fleet
            ? "Saved in this browser as the DMR fleet label for this radio."
            : "Saved in this browser and included in SDRTrunk XML exports."}
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="p25-radio-dialog-actions">
          {exact && (
            <button
              type="button"
              onClick={() => {
                onChange(
                  aliases.filter(
                    (a) =>
                      !(a.id === id && (a.max === undefined || a.max === id))
                  )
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
};
