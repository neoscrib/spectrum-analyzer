import {useRef} from "react";
import {Check, Download, RefreshCw, X} from "lucide-react";
import {useAppUpdates} from "./useAppUpdates";

/** Installation/offline support belongs to production builds. The dev server
 * intentionally never registers a worker, so HMR stays network-backed. */
interface IProductionAppAccessProps {
  canUpdate: boolean;
}

export const ProductionAppAccess: React.FC<IProductionAppAccessProps> = ({
  canUpdate
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const {
    status,
    online,
    installed,
    prompt,
    install,
    waiting,
    updating,
    error,
    retry,
    update
  } = useAppUpdates({canUpdate});
  const offlineTitle = () => {
    if (status === "ready") {
      return "Offline ready";
    }
    if (status === "preparing") {
      return "Saving app for offline use…";
    }
    if (status === "unsupported") {
      return "Offline access unavailable";
    }
    return "Offline setup incomplete";
  };
  const offlineDescription = () => {
    if (status === "ready") {
      return `All decoders are saved on this device. ${online ? "" : "You’re offline."}`;
    }
    if (status === "unsupported") {
      return "Open Spectrum over HTTPS or localhost in Chrome or Edge.";
    }
    return "Keep this window open while the app and decoders are saved.";
  };
  const renderInstallation = () => {
    if (installed) {
      return (
        <p className="app-access-detail">
          Spectrum is installed. You can open it from your apps.
        </p>
      );
    }
    if (prompt) {
      return (
        <button
          className="button primary"
          type="button"
          onClick={() => void install()}
          disabled={status !== "ready"}
        >
          Install Spectrum
        </button>
      );
    }
    return (
      <p className="app-access-detail">
        In Chrome or Edge, choose <strong>Install Spectrum</strong> from the
        address bar or browser menu. If it’s already installed, open it from
        your apps.
      </p>
    );
  };

  return (
    <>
      <button
        className="app-access-button"
        type="button"
        onClick={() => dialog.current?.showModal()}
      >
        <Download size={16} aria-hidden="true" />
        <span>{installed ? "App" : "Install app"}</span>
        <i className={waiting ? "update" : status} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        className="app-access-dialog"
        aria-labelledby="app-access-title"
        onCancel={(event) => {
          if (updating) {
            event.preventDefault();
          }
        }}
      >
        <div className="app-access-heading">
          <h2 id="app-access-title">Spectrum app</h2>
          <button
            className="icon-button"
            type="button"
            aria-label="Close app options"
            disabled={updating}
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <p>
          Install Spectrum to open it in its own window and use your radio
          without a network connection.
        </p>
        <div
          className={`offline-status ${status}`}
          role="status"
          aria-label="Offline app availability"
        >
          {status === "ready" ? <Check size={18} /> : <Download size={18} />}
          <div>
            <strong>{offlineTitle()}</strong>
            <p>{offlineDescription()}</p>
          </div>
        </div>
        <p className="app-access-detail">
          Decoder files are saved to disk and loaded into memory only when
          selected. RadioReference lookup needs a connection; saved aliases and
          radio decoding work offline.
        </p>
        {error && (
          <p className="app-access-error" role="alert">
            {error}
          </p>
        )}
        {status === "error" && (
          <button
            className="button secondary"
            type="button"
            onClick={() => void retry()}
          >
            Retry offline setup
          </button>
        )}
        {renderInstallation()}
        {waiting && (
          <div className="app-access-update">
            <strong>A Spectrum update is ready</strong>
            <p>
              {canUpdate
                ? "Reload to use the new version."
                : "Stop reception and finish saving your recording before updating."}
            </p>
            <button
              className="button secondary"
              type="button"
              disabled={!canUpdate || updating}
              onClick={() => void update()}
            >
              <RefreshCw size={15} />
              {updating ? "Updating…" : "Update and reload"}
            </button>
          </div>
        )}
      </dialog>
    </>
  );
};
