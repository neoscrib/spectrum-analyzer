import {useContext} from "react";
import {validRadioId} from "../p25/radio-aliases";
import {RadioAliases} from "./radio-alias-context";

/** Keep the numeric ID visible: names can change, the received address cannot. */
interface IP25RadioIdProps {
  id: number;
}

export const P25RadioId: React.FC<IP25RadioIdProps> = ({id}) => {
  const context = useContext(RadioAliases);
  if (!validRadioId(id)) {
    return <>—</>;
  }
  const name = context?.resolve(id)?.name;
  if (!context) {
    return <>{id}</>;
  }

  return (
    <button
      type="button"
      className="p25-radio-id"
      aria-label={`Edit alias for radio ${id}`}
      title={`Edit alias for radio ${id}`}
      onClick={() => context.edit(id)}
    >
      {name && <span className="p25-radio-name">{name}</span>}
      <span className={name ? "p25-radio-number" : undefined}>{id}</span>
    </button>
  );
};
