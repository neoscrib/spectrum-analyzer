import {Summary} from "./Summary";
import {displayValue} from "./display-value";
import {useState} from "react";
import type {Rtl433Message as Message} from "../rtl433/model";
import {Rtl433PacketInspector} from "./Rtl433PacketInspector";

interface IRtl433MessageProps {
  message: Message;
  defaultOpen: boolean;
}

export const Rtl433Message: React.FC<IRtl433MessageProps> = ({
  message: m,
  defaultOpen
}) => {
  const [expanded, setExpanded] = useState(defaultOpen);

  return (
    <details
      className="rtl433-message"
      open={defaultOpen}
      data-message-id={m.id}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <Summary>
        <strong>{displayValue(m.data.model ?? "Unknown device")}</strong>
        <span>
          {m.data.id !== undefined
            ? `ID ${displayValue(m.data.id)}`
            : `Protocol ${displayValue(m.data.protocol ?? "?")}`}
        </span>
        <span>
          {(m.frequency / 1e6).toFixed(4)} MHz ·{" "}
          {m.source === "test" ? "GENERATED TEST" : "LIVE"} ·{" "}
          {displayValue(m.data.time ?? "—")}
        </span>
      </Summary>
      {expanded && <Rtl433PacketInspector message={m} />}
    </details>
  );
};
