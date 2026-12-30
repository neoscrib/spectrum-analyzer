import {useMemo, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {radioAliasResolver, type RadioAlias} from "../p25/radio-aliases";
import {RadioAliases} from "./radio-alias-context";
import {RadioAliasDialog} from "./RadioAliasDialog";

interface IP25RadioAliasProviderProps {
  aliases: RadioAlias[];
  onChange: (aliases: RadioAlias[]) => void;
  fleet?: boolean;
  children: ReactNode;
}

export const P25RadioAliasProvider: React.FC<IP25RadioAliasProviderProps> = ({
  aliases,
  onChange,
  fleet = false,
  children
}) => {
  const resolve = useMemo(() => radioAliasResolver(aliases), [aliases]);
  const [editing, setEditing] = useState<number | null>(null);

  return (
    <RadioAliases.Provider value={{resolve, edit: setEditing}}>
      {children}
      {editing !== null &&
        createPortal(
          <RadioAliasDialog
            fleet={fleet}
            key={editing}
            id={editing}
            aliases={aliases}
            onChange={onChange}
            onClose={() => setEditing(null)}
          />,
          document.body
        )}
    </RadioAliases.Provider>
  );
};
