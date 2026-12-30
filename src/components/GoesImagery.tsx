import type * as goesModule from "../gpu/goes";
import {required} from "../required.ts";
import {Trial} from "../gpu/trial";
import {useEffect, useRef, useState} from "react";
import {Download} from "lucide-react";
import type {Scan} from "../goes/archive";
import {download} from "../meteor/iq";
import type {Settings} from "../model";

type Preview = Trial<Awaited<ReturnType<typeof goesModule.imagePreview>>>;

const paint = (
  canvas: HTMLCanvasElement,
  scan: Scan,
  crop: boolean,
  preview: boolean,
  trial?: Preview
) => {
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
        const v = row[Math.floor((x * scan.width) / w)] ?? 0;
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
};

const title = (scan: Scan) => {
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
};

interface IGoesImageryProps {
  scans: Scan[];
  mode: Settings["acceleration"];
}

export const GoesImagery: React.FC<IGoesImageryProps> = ({scans, mode}) => {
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
  const current =
    scans.find((s) => s.key === selected) ?? required(scans[0], "GOES scan");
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
  }, [scan, crop, mode]);
  const png = async () => {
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
  };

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
};
