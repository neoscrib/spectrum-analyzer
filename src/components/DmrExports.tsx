import {download} from "../meteor/iq";
import type {DmrBatch} from "../dmr/model";
import {canExport, diagnostics, geojson, pcap} from "../dmr/export";

interface IDmrExportsProps {
  b: DmrBatch | null;
  labels: Record<string, string>;
}

export const DmrExports: React.FC<IDmrExportsProps> = ({b, labels}) => {
  const haveIP = b?.events.some((e) => canExport(e, b.referenceTime));

  return (
    <div className="ais-toolbar">
      <button
        className="button"
        disabled={!b?.events.length}
        onClick={() =>
          b &&
          download(
            new Blob([JSON.stringify(diagnostics(b), null, 2)], {
              type: "application/json"
            }),
            "dmr-diagnostics.json"
          )
        }
      >
        Export diagnostics
      </button>
      <button
        className="button"
        disabled={!haveIP}
        onClick={() => b && download(pcap(b), "dmr.pcap")}
      >
        Export IP PCAP
      </button>
      <button
        className="button"
        disabled={!b?.observations.length}
        onClick={() =>
          b &&
          download(
            new Blob([JSON.stringify(geojson(b.observations, labels))], {
              type: "application/geo+json"
            }),
            "dmr-fleet.geojson"
          )
        }
      >
        Export fleet GeoJSON
      </button>
    </div>
  );
};
