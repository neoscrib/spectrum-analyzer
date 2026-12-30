import {useState} from "react";
import type {GoesFile} from "../goes/model";
import {graphicType} from "../goes/products";
import {download} from "../meteor/iq";
import {fileBlob} from "./goes-file";
import {GoesGraphic} from "./GoesGraphic";

const downloadName = (file: GoesFile) => {
  if (file.kind === "Graphic") {
    const ext = graphicType(file.data)?.split("/")[1] ?? "bin";
    return /\.(?:jpe?g|gif|png)$/i.test(file.name)
      ? file.name
      : file.name + "." + ext;
  }
  if (file.kind === "Data") {
    return file.name + ".bin";
  }
  if (file.kind === "DCS" && !/\.dcs$/i.test(file.name)) {
    return file.name + ".dcs";
  }
  return file.name;
};

interface IGoesFilesProps {
  files: GoesFile[];
}

export const GoesFiles: React.FC<IGoesFilesProps> = ({files}) => {
  const [filter, setFilter] = useState("");
  const [choice, choose] = useState<GoesFile>();
  const filtered = files.filter((f) =>
    (f.kind + " " + f.name).toLowerCase().includes(filter.trim().toLowerCase())
  );
  const file =
    choice && filtered.includes(choice)
      ? choice
      : (filtered.find(
          (f) => f.kind === "EMWIN" || f.kind === "Text" || f.kind === "Graphic"
        ) ?? filtered[0]);
  const renderProduct = () => {
    if (!file) {
      return null;
    }
    if (file.kind === "Graphic") {
      return <GoesGraphic file={file} />;
    }
    if (file.kind === "Text" || file.kind === "EMWIN") {
      return (
        <pre>
          {new TextDecoder().decode(file.data.subarray(0, 65536))}
          {file.data.length > 65536 ? "\n… Preview truncated" : ""}
        </pre>
      );
    }
    if (file.kind === "ZIP") {
      return (
        <p className="caption">
          Archive could not be verified or unpacked. Original ZIP retained.
        </p>
      );
    }
    return null;
  };

  return (
    <div className="goes-files">
      <div className="goes-toolbar">
        <h3>Received files</h3>
        <input
          type="search"
          placeholder="Filter files…"
          aria-label="Filter GOES files"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      <div className="goes-list">
        {filtered.map((f) => (
          <button
            key={f.name + "-" + f.seconds + "-" + files.indexOf(f)}
            aria-pressed={file === f}
            onClick={() => choose(f)}
          >
            <span>
              {f.kind} · VC {f.vc} · {f.seconds.toFixed(1)} s
            </span>
            {f.name}
          </button>
        ))}
        {!filtered.length && (
          <p className="caption">
            {files.length ? "No matches." : "Waiting for a complete product."}
          </p>
        )}
      </div>
      {file && (
        <>
          <div className="goes-toolbar">
            <span className="caption">
              {file.data.length.toLocaleString()} bytes
            </span>
            <button
              className="button"
              onClick={() => download(fileBlob(file), downloadName(file))}
            >
              Save file
            </button>
          </div>
          <p className="caption">{file.name}</p>
          {renderProduct()}
        </>
      )}
    </div>
  );
};
