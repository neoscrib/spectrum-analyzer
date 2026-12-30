import {useState} from "react";
import type {Settings} from "../model";
import type {MeteorStatus, ChannelImage} from "../meteor/model";
import {MeteorImageChannel, meteorPng} from "./MeteorImageChannel";
import type {NoteTarget} from "../library/db";
import {uploadFile, listAssets, storageError} from "../library/storage";

interface IMeteorImagesProps {
  capture: string | undefined;
  images: ChannelImage[];
  onNote: (target: NoteTarget) => void;
  passSettings: Settings;
  status: MeteorStatus | null;
  source: string;
}

export const MeteorImages: React.FC<IMeteorImagesProps> = ({
  capture,
  images,
  onNote,
  passSettings,
  status,
  source
}) => {
  const [enhance, setEnhance] = useState(false);
  const [channel, setChannel] = useState(64);
  const [savingPass, setSavingPass] = useState(false);
  const [passError, setPassError] = useState("");
  const savePass = async () => {
    setSavingPass(true);
    setPassError("");
    try {
      const {passNote} = await import("../library/report");
      const recording = capture
        ? (await listAssets()).find((f) => f.recording && f.name === capture)
        : undefined;
      const pictures = [];
      for (const image of images) {
        pictures.push(await uploadFile(await meteorPng(image)));
      }
      onNote(passNote(passSettings, status, pictures, recording, source));
    } catch (e) {
      setPassError(storageError(e));
    } finally {
      setSavingPass(false);
    }
  };
  const selected = images.find((i) => i.apid === channel) ?? images[0];

  return (
    <>
      <div className="meteor-image-heading">
        <h3>Satellite imagery</h3>
        {(!!images.length || !!status) && (
          <button
            className="small"
            disabled={savingPass}
            onClick={() => void savePass()}
            title="Create a pass note and save the raw channel images to the library"
          >
            {savingPass ? "Saving images…" : "Save pass to notes"}
          </button>
        )}
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={enhance}
            onChange={(e) => setEnhance(e.target.checked)}
          />
          Enhance display contrast
        </label>
      </div>
      {passError && (
        <p role="alert" className="error">
          {passError}
        </p>
      )}
      {images.length ? (
        <>
          <div
            className="meteor-channel-tabs"
            role="group"
            aria-label="Satellite image channels"
          >
            {images.map((i) => (
              <button
                className={`small ${selected?.apid === i.apid ? "active" : ""}`}
                key={i.apid}
                aria-pressed={selected?.apid === i.apid}
                onClick={() => setChannel(i.apid)}
              >
                CH {i.apid - 63} · {i.width} × {i.height}
              </button>
            ))}
          </div>
          {selected && (
            <MeteorImageChannel
              key={selected.apid}
              image={selected}
              enhance={enhance}
            />
          )}
        </>
      ) : (
        <p className="empty-state">
          Images appear incrementally after valid LRPT image packets arrive. Use
          your existing V-dipole for a satellite pass, or replay a compatible
          capture.
        </p>
      )}
      <p className="caption">
        Raw grayscale channels and optional contrast enhancement match the
        reference decoder. Each channel is bounded to 12,000 scan rows. Missing
        strips remain black; rejected JPEG packets are counted above. Channels
        can begin on different scan rows; images are not registered RGB
        composites, calibrated temperatures, or maps.{" "}
        <a
          href="/licenses/meteor-provenance.md"
          target="_blank"
          rel="noreferrer"
        >
          Decoder source and licenses
        </a>
      </p>
    </>
  );
};
