import type {Dispatch, SetStateAction} from "react";
import {P25RadioAliasProvider} from "./P25RadioAliasProvider";
import type {P25Mix} from "../p25/audio";
import type {P25Config, P25Feed} from "../p25/model";
import {P25PanelContents} from "./P25PanelContents";

export interface IP25PanelProps {
  mix: P25Mix;
  onMix: (mix: P25Mix) => void;
  config: P25Config;
  onChange: Dispatch<SetStateAction<P25Config>>;
  feed: P25Feed;
  generation: number;
  test: boolean;
  active: boolean;
  playing: boolean;
  control: number;
  sites: P25Config[];
  legacy: boolean;
  onTune: (hz: number, site?: P25Config) => Promise<boolean>;
}

export const P25Panel: React.FC<IP25PanelProps> = (props) => {
  return (
    <P25RadioAliasProvider
      aliases={props.config.radioAliases ?? []}
      onChange={(radioAliases) => props.onChange((c) => ({...c, radioAliases}))}
    >
      <P25PanelContents {...props} />
    </P25RadioAliasProvider>
  );
};
