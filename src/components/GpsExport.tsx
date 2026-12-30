import type {GpsBatch} from "../gps/model";
import type {Settings} from "../model";

interface IGpsExportProps {
  batch: GpsBatch | null;
  name: "GPS L1 C/A" | "GPS L2C";
  settings: Settings;
}

export const GpsExport: React.FC<IGpsExportProps> = ({
  batch,
  name,
  settings
}) => {
  const exportData = () => {
    if (!batch) {
      return;
    }
    const blob = new Blob(
      [
        JSON.stringify(
          {
            receiver: "Spectrum " + name,
            version: 1,
            options: settings.gps,
            ...batch
          },
          null,
          2
        )
      ],
      {type: "application/json"}
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gps-reception.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <button className="button" disabled={!batch} onClick={exportData}>
      Export GPS observations & navigation
    </button>
  );
};
