import {X} from "lucide-react";
import {useAnalyzer} from "./useAnalyzer";

export const PageStatus: React.FC = () => {
  const {
    hardware: {searchMode, busy, source, receiver, active, error, setError},
    plotState: {phoneLayout},
    workspace: {help}
  } = useAnalyzer();
  const searchLabel = () => {
    if (searchMode) {
      if (searchMode === "dmr") {
        return "Discovering DMR channels…";
      }
      return "Finding frequency…";
    }
    if (busy) {
      return "Applying…";
    }
    if (source === "live") {
      return `${receiver.name} connected`;
    }
    if (source === "replay") {
      return "Replaying local I/Q";
    }
    if (source === "test") {
      return "Generated test signal";
    }
    return "Receiver disconnected";
  };

  return (
    <>
      {!phoneLayout && (
        <div className="page-heading">
          <div>
            <div className="eyebrow">THE RADIO SPECTRUM, IN YOUR BROWSER</div>
            <h1>Explore the airwaves.</h1>
            <p>Tune in, take a closer look, and decode what you find.</p>
          </div>
          <div className={`connection-pill ${active ? "connected" : ""}`}>
            <span />
            {searchLabel()}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="error-banner">
          <span>{error}</span>
          <button
            className="icon-button"
            aria-label="Dismiss error"
            onClick={() => setError("")}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {help && (
        <div className="help-panel">
          <div>
            <h2>Connect your radio</h2>
            <p>
              Choose RTL-SDR or HackRF over USB in Chrome or Edge, or a SoapySDR
              bridge, close other SDR applications, then choose your receiver in
              the USB picker. Linux users can run{" "}
              <code>bash scripts/prepare-usb.sh</code> if the TV driver holds
              the interface.
            </p>
          </div>
          <div>
            <h2>Three independent controls</h2>
            <p>
              <strong>Center frequency</strong> tunes the hardware.{" "}
              <strong>Display span</strong> zooms within the captured band.{" "}
              <strong>Decoder frequency</strong> selects a channel in that
              capture. Click the spectrum or use the frequency field. WFM
              automatically decodes stereo when a stable pilot is present, with
              a mono fallback for weak signals.
            </p>
          </div>
        </div>
      )}
    </>
  );
};
