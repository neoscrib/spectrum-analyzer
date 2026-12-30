import type {ControlChannel, SystemInformation} from "../p25/model";
import {frequency, channelName} from "./p25-format";

interface IP25ChannelsProps extends Pick<
  SystemInformation,
  "primary" | "secondary"
> {}

export const P25Channels: React.FC<IP25ChannelsProps> = ({
  primary,
  secondary
}) => {
  const row = (name: string, c: ControlChannel) => (
    <tr key={`${name}:${c.id}`}>
      <td>{name}</td>
      <td>{channelName(c.id)}</td>
      <td title={c.downlink === null ? undefined : `${c.downlink} Hz`}>
        {frequency(c.downlink)}
      </td>
      <td title={c.uplink === null ? undefined : `${c.uplink} Hz`}>
        {frequency(c.uplink)}
      </td>
    </tr>
  );

  return (
    <div className="p25-table-scroll">
      <table aria-label="Site control channels">
        <thead>
          <tr>
            <th>Role</th>
            <th>Channel</th>
            <th>Downlink (MHz)</th>
            <th>Uplink (MHz)</th>
          </tr>
        </thead>
        <tbody>
          {primary && row("Primary", primary)}
          {secondary.map((c) => row("Secondary", c))}
        </tbody>
      </table>
    </div>
  );
};
