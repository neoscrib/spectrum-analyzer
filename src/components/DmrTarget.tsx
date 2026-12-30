import type {DmrCall} from "../dmr/model";
import {P25RadioId} from "./P25RadioId";

interface IDmrTargetProps {
  call: DmrCall;
}

export const DmrTarget: React.FC<IDmrTargetProps> = ({call}) => {
  return call.Group ? <>TG {call.Target}</> : <P25RadioId id={call.Target} />;
};
