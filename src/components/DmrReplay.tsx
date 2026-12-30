import {Summary} from "./Summary";
import {useState} from "react";
import {IqReplayControls} from "./IqReplayControls";
import type {IqReplayRequest} from "../recording/replay";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";

interface IDmrReplayProps {
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}

export const DmrReplay: React.FC<IDmrReplayProps> = ({
  settings,
  active,
  busy,
  replay,
  onReplay,
  onStop
}) => {
  const [epoch, setEpoch] = useState("");

  return (
    <details className="ais-details ais-replay">
      <Summary>Replay DMR IQ</Summary>
      <p className="caption">
        2.4 MSPS CU8. Spectrum DMR recordings restore the tuned channel and any
        saved additional frequencies for replay. Otherwise tune it inside the
        recorded band before replay or the file center is used. PCAP requires a
        capture timestamp.
      </p>
      <div className="ais-controls">
        <label>
          Raw IQ start (optional UTC)
          <input
            placeholder="2026-01-01T00:00:00Z"
            value={epoch}
            onChange={(e) => setEpoch(e.target.value)}
          />
        </label>
      </div>
      <IqReplayControls
        label="DMR"
        className="ais-controls"
        settings={settings}
        active={active}
        busy={busy}
        replay={replay}
        onReplay={onReplay}
        onStop={onStop}
        referenceTime={() => {
          if (
            epoch &&
            (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:|\.\d+)Z$/.test(epoch) ||
              !Number.isFinite(Date.parse(epoch)))
          ) {
            throw Error("Enter an ISO timestamp ending in Z.");
          }
          return epoch || undefined;
        }}
      />
    </details>
  );
};
