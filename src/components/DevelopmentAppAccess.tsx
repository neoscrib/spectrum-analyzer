import {useRef} from "react";
import {Download, X} from "lucide-react";

/** Keep installation discoverable on the development page while the offline
 * worker remains isolated to the built app's origin. */
export const DevelopmentAppAccess: React.FC = () => {
  const dialog = useRef<HTMLDialogElement>(null);
  const installUrl = new URL("/", location.href);
  installUrl.port = "5177";

  return (
    <>
      <button
        className="app-access-button"
        type="button"
        onClick={() => dialog.current?.showModal()}
      >
        <Download size={16} aria-hidden="true" />
        <span>Install app</span>
      </button>
      <dialog
        ref={dialog}
        className="app-access-dialog"
        aria-labelledby="app-access-title"
      >
        <div className="app-access-heading">
          <h2 id="app-access-title">Install Spectrum</h2>
          <button
            className="icon-button"
            type="button"
            aria-label="Close app options"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <p>
          This is the development version. Open the installable version to set
          up offline access.
        </p>
        <a
          className="button primary"
          href={installUrl.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open installable app
        </a>
        <p className="app-access-detail">
          Opens {installUrl.origin} in a new tab. Your current radio session
          stays here.
        </p>
      </dialog>
    </>
  );
};
