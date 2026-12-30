import {P25SiteControls} from "../components/P25SiteControls";
import {useAnalyzer} from "./useAnalyzer";

export const TrunkControls: React.FC = () => {
  const {
    hardware: {settings, setSettings, recordLocked},
    p25: {
      profileSaveFailed,
      primary,
      profiles,
      p25Config,
      setP25Config,
      controlSearchMessage
    },
    tuning: {tuneP25}
  } = useAnalyzer();

  return (
    <>
      {settings.decoder === "p25" && (
        <div className="wwv-controls">
          {profileSaveFailed && (
            <p role="alert" className="p25-error">
              Browser storage unavailable. Changes to P25 profiles are
              temporary.
            </p>
          )}
          <P25SiteControls
            key={primary}
            sites={profiles.sites}
            config={p25Config}
            control={settings.channel}
            onTune={tuneP25}
            onSave={setP25Config}
          />
          <label className="checkbox-label p25-auto-center">
            <input
              type="checkbox"
              aria-label="Auto-center active talkgroups"
              checked={p25Config.autoCenter !== false}
              onChange={(e) => {
                const autoCenter = e.target.checked;
                setP25Config((c) => ({...c, autoCenter}));
                setSettings((previous) => ({
                  ...previous,
                  p25AutoCenter: autoCenter
                }));
              }}
            />
            Auto-center active talkgroups
          </label>
          <p className="caption">
            {recordLocked && p25Config.autoCenter !== false
              ? "Auto-centering paused while recording."
              : "Fits more enabled voice channels alongside the control channel. Channels too far apart cannot share the 2.4 MHz capture. Retunes can briefly interrupt audio."}
          </p>
          <label className="checkbox-label p25-auto-center">
            <input
              type="checkbox"
              aria-label="Automatically find control channel"
              checked={p25Config.autoControl === true}
              onChange={(event) =>
                setP25Config((previous) => ({
                  ...previous,
                  autoControl: event.target.checked
                }))
              }
            />
            Automatically find control channel
          </label>
          <p className="caption" role="status" data-testid="p25-control-search">
            {recordLocked && p25Config.autoControl
              ? "Control-channel search paused while recording."
              : controlSearchMessage ||
                "When enabled, loss of control lock for 5 seconds starts a search through learned site controls and saved frequencies. Search pauses during receiver changes or stalled input."}
          </p>
        </div>
      )}
    </>
  );
};
