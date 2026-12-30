import type {DmrCall} from "../dmr/model";
import {P25RadioId} from "./P25RadioId";

interface IDmrCallerProps {
  call: DmrCall;
}

export const DmrCaller: React.FC<IDmrCallerProps> = ({call}) => {
  return (
    <>
      <P25RadioId id={call.Source} />
      {call.Alias && <small className="p25-call-mode">{call.Alias}</small>}
    </>
  );
};
