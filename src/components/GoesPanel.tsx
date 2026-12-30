import {Trial} from "../gpu/trial";
type Preview = Trial<
  Awaited<ReturnType<typeof import("../gpu/goes").imagePreview>>
>;
import {useEffect, useRef, useState} from "react";
import {Download, Satellite} from "lucide-react";
import type {Archive, Scan} from "../goes/archive";
import type {GoesFile, GoesBatch} from "../goes/model";
import {graphicType} from "../goes/products";
import {download} from "../meteor/iq";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import type {IqReplayRequest} from "../recording/replay";
import {CollapsibleSection} from "./CollapsibleSection";
import {IqReplayControls} from "./IqReplayControls";
import "./goes.css";

type Props = {
  archive: Archive | null;
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
};
function Constellation({points}: {points?: Float32Array}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    ctx.clearRect(0, 0, 240, 120);
    ctx.fillStyle = "#283640";
    ctx.fillRect(120, 0, 1, 120);
    ctx.fillRect(0, 60, 240, 1);
    ctx.fillStyle = "rgba(125,233,191,0.6)";
    if (points) {
      for (let i = 0; i < points.length; i += 2) {
        ctx.fillRect(120 + points.at(i)! * 54, 60 - points[i + 1] * 54, 2, 2);
      }
    }
  }, [points]);
  return (
    <canvas
      ref={ref}
      width="240"
      height="120"
      aria-label="BPSK constellation"
    />
  );
}
function Stats({s}: {s?: Omit<GoesBatch, "strips" | "products">}) {
  const readings = [
    ["Valid / rejected frames", `${s?.valid ?? 0} / ${s?.rejected ?? 0}`],
    [
      "Carrier offset",
      s?.locked ? Math.round(s.offset).toLocaleString() + " Hz" : "—"
    ],
    ["Viterbi bit errors", s?.valid ? `${s.viterbi} / 16,320` : "—"],
    ["RS bytes corrected", s?.corrected ?? 0],
    ["Packets / CRC failures", `${s?.packets ?? 0} / ${s?.crcErrors ?? 0}`],
    ["Files / image rows", `${s?.files ?? 0} / ${s?.lines ?? 0}`]
  ];
  return (
    <>
      <div className="goes-overview">
        <Constellation points={s?.constellation} />
        <dl>
          {readings.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <details className="goes-details">
        <summary>Link diagnostics</summary>
        <p className="caption">
          927 ksym/s · BPSK · 1.205 MHz · NRZ-M · RS (255,223) × 4
        </p>
        {s && (
          <>
            <p className="caption">
              {s.seconds.toFixed(1)} s · {s.rate / 1e6} MSPS · {s.idle} idle
              frames · {s.missing} missing frames · {s.discarded} discarded
              transfers · I/Q power contrast {(100 * s.quality).toFixed(1)}%
            </p>
            <p className="caption">
              Viterbi errors compare the latest valid frame against its
              re-encoded symbols. All other counts are session totals.
            </p>
            <div className="goes-vc">
              {Object.entries(s.channels).map(([vc, count]) => (
                <span className="chip" key={vc}>
                  VC {vc} · {count}
                </span>
              ))}
            </div>
          </>
        )}
      </details>
    </>
  );
}

function paint(
  canvas: HTMLCanvasElement,
  scan: Scan,
  crop: boolean,
  preview: boolean,
  trial?: Preview
) {
  const y0 = crop ? scan.first : 0;
  const height = crop ? scan.end - y0 : scan.height;
  const scale = preview ? Math.min(1, 1200 / scan.width, 1200 / height) : 1;
  const w = (canvas.width = Math.max(1, Math.round(scan.width * scale)));
  const h = (canvas.height = Math.max(1, Math.round(height * scale)));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw Error("Canvas unavailable");
  }
  const started = performance.now();
  const gpu = trial?.ready;
  if (gpu && trial) {
    try {
      gpu.draw(ctx, scan, y0, height);
      trial.record("gpu", started);
      return;
    } catch (e) {
      trial.fail(e);
    }
  }
  // Render in bands to avoid duplicating an entire full-disk RGBA buffer.
  const tile = ctx.createImageData(w, Math.min(64, h));
  for (let start = 0; start < h; start += tile.height) {
    tile.data.fill(0);
    for (let j = 0; j < tile.height && start + j < h; j++) {
      const row = scan.rows.get(y0 + Math.floor(((start + j) * height) / h));
      if (!row) {
        continue;
      }
      for (let x = 0, k = 4 * j * w; x < w; x++, k += 4) {
        const v = row[Math.floor((x * scan.width) / w)];
        // oxlint-disable-next-line security/detect-object-injection -- RGBA byte offset within the current tile.
        tile.data[k] = v;
        tile.data[k + 1] = v;
        tile.data[k + 2] = v;
        tile.data[k + 3] = 255;
      }
    }
    ctx.putImageData(tile, 0, start);
  }
  trial?.record("cpu", started);
}
function title(scan: Scan) {
  const channel = scan.name.match(/-M\dC(\d\d)_G(\d\d)/);
  const label = channel
    ? `GOES-${channel[2]} · Ch ${channel[1]}`
    : scan.name.replace(/\.lrit$/i, "");
  return (
    label +
    " · " +
    (scan.rows.size === scan.height
      ? "Complete"
      : `${scan.rows.size} / ${scan.height} rows`)
  );
}
function Imagery({
  scans,
  mode
}: {
  scans: Scan[];
  mode: Settings["acceleration"];
}) {
  const trial = useRef<Preview | undefined>(undefined);
  useEffect(() => {
    if (mode === "cpu") {
      return;
    }
    const workload = new Trial(mode, "GOES preview", async (hw) =>
      (await import("../gpu/goes")).imagePreview(hw)
    );
    trial.current = workload;
    return () => {
      workload.dispose();
      trial.current = undefined;
    };
  }, [mode]);
  const [selected, select] = useState("");
  const [crop, setCrop] = useState(false);
  const [detail, setDetail] = useState(false);
  const [animation, animate] = useState<Scan[]>([]);
  const [index, setIndex] = useState(0);
  const [saving, save] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLCanvasElement>(null);
  const current = scans.find((s) => s.key === selected) ?? scans[0];
  const scan = animation.at(index) ?? current;
  const sequence = scans
    .filter(
      (s) =>
        s.vc === current.vc &&
        s.product === current.product &&
        s.width === current.width &&
        s.height === current.height &&
        s.rows.size === s.height &&
        s.name.split("_s")[0] === current.name.split("_s")[0]
    )
    .reverse();
  useEffect(() => {
    if (!animation.length) {
      return;
    }
    const id = setInterval(
      () => setIndex((i) => (i + 1) % animation.length),
      700
    );
    return () => clearInterval(id);
  }, [animation]);
  useEffect(() => {
    paint(ref.current!, scan, crop, true, trial.current);
  }, [scan, crop]);
  async function png() {
    const canvas = document.createElement("canvas");
    save(true);
    setError("");
    try {
      paint(canvas, scan, false, false);
      const blob = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done)
      );
      if (!blob) {
        throw Error();
      }
      download(
        blob,
        scan.name.replace(/\.lrit$/i, "") +
          (scan.rows.size === scan.height ? "" : "-partial") +
          ".png"
      );
    } catch {
      setError("Image export failed. This browser may limit large canvases.");
    } finally {
      canvas.width = 0;
      save(false);
    }
  }
  return (
    <div className="goes-imagery">
      <div className="goes-toolbar">
        <select
          aria-label="Received image"
          value={selected === current.key ? selected : ""}
          disabled={!!animation.length}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Latest image</option>
          {scans.map((s) => (
            <option key={s.key} value={s.key}>
              {title(s)} · {s.seconds.toFixed(1)} s
            </option>
          ))}
        </select>
        <button
          className="button"
          disabled={sequence.length < 2 && !animation.length}
          onClick={() => {
            setIndex(0);
            animate(animation.length ? [] : sequence);
          }}
        >
          {animation.length ? "Stop loop" : "Loop scans"}
        </button>
        <button className="button" disabled={saving} onClick={() => void png()}>
          <Download size={14} /> Save PNG
        </button>
      </div>
      <div className={detail ? "goes-frame goes-zoom" : "goes-frame"}>
        <canvas ref={ref} aria-label="GOES image preview" />
      </div>
      <div className="goes-toolbar">
        <strong>{title(scan)}</strong>
        {scan.width > 800 && (
          <label>
            <input
              type="checkbox"
              checked={detail}
              onChange={(e) => setDetail(e.target.checked)}
            />{" "}
            Zoom preview
          </label>
        )}
        {scan.rows.size < scan.height && (
          <label>
            <input
              type="checkbox"
              checked={crop}
              onChange={(e) => setCrop(e.target.checked)}
            />{" "}
            Fit received rows
          </label>
        )}
      </div>
      <p className="caption">
        {scan.name} · {scan.width} × {scan.height} · VC {scan.vc}
      </p>
      <p className="caption">
        {scan.rows.size < scan.height
          ? "Partial image. Missing rows are transparent in the full-size PNG. "
          : ""}
        {sequence.length < 2
          ? "Loop playback needs two complete scans of the same product."
          : ""}
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function downloadName(file: GoesFile) {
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
}
function fileBlob(f: GoesFile) {
  return new Blob([f.data.slice()], {
    type: graphicType(f.data) ?? "application/octet-stream"
  });
}
function Graphic({file}: {file: GoesFile}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const value = URL.createObjectURL(fileBlob(file));
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  return url ? <img alt={file.name} src={url} /> : null;
}
function Files({files}: {files: GoesFile[]}) {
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
    if (file.kind === "Graphic") {
      return <Graphic file={file} />;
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
}
export default function GoesPanel(p: Props) {
  const s = p.archive?.status;
  const signalStatus = () => {
    if (!p.active) {
      if (s?.source === "replay") {
        return "Replay ended";
      }
      return "Stopped";
    }
    if (s?.locked) {
      return "Frame lock";
    }
    return "Acquiring";
  };
  const renderSourceNote = () => {
    if (s?.source === "test") {
      return (
        <p className="p25-test-note">
          GENERATED IQ · Simulated imagery and messages
        </p>
      );
    }
    if (s?.source === "replay") {
      return (
        <p className="p25-test-note">
          IQ REPLAY · Images and weather bulletins are from a recording.
        </p>
      );
    }
    return (
      <p className="caption">
        Aim a fixed L-band dish at GOES East or West. Use a 1.7 GHz feed and
        filtered LNA. Bias power is controlled by your hardware.
      </p>
    );
  };
  return (
    <CollapsibleSection
      className="ais-panel goes-panel"
      title="GOES HRIT / EMWIN"
      aria-label="GOES reception"
      header={
        <div className="nfm-heading">
          <h2>
            GOES HRIT / EMWIN <small>1694.1 MHz · WASM</small>
          </h2>
          <span
            className={`chip ${s?.locked && p.active ? "goes-locked" : ""}`}
            role="status"
          >
            {signalStatus()}
          </span>
        </div>
      }
    >
      {renderSourceNote()}
      <Stats s={s} />
      <div className="goes-products">
        {p.archive?.scans.length ? (
          <Imagery scans={p.archive.scans} mode={p.settings.acceleration} />
        ) : (
          <div className="goes-empty">
            <Satellite size={32} />
            <h3>Waiting for imagery</h3>
            <p className="caption">
              {s?.locked
                ? "Frames received. Image rows appear after the next image header."
                : "Select the GOES test signal, replay IQ or connect your receiver."}
            </p>
          </div>
        )}
        <Files files={p.archive?.files ?? []} />
      </div>
      <p className="caption">
        Session history holds up to 16 scans (96 MiB) and 120 files (32 MiB).
        Save products before restarting or retuning.
      </p>
      <details className="ais-details">
        <summary>Replay GOES IQ</summary>
        <p className="caption">
          Use 1.5–6 MSPS IQ containing 1694.1 MHz. Stereo IQ WAV uses the file’s
          sample rate and the current capture center.
        </p>
        <IqReplayControls
          label="GOES"
          className="ais-controls"
          settings={p.settings}
          active={p.active}
          busy={p.busy}
          replay={p.replay}
          onReplay={p.onReplay}
          onStop={p.onStop}
        />
      </details>
    </CollapsibleSection>
  );
}
