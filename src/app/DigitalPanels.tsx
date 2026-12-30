import {applyGpsOptions} from "../model";
import {AIS_CENTER, AIS_CHANNELS} from "../ais/model";
import {lazy, Suspense} from "react";
import {useAnalyzer} from "./useAnalyzer";

const GoesPanel = lazy(() => import("../components/GoesPanel"));
const NxdnPanel = lazy(() =>
  import("../components/NxdnPanel").then((m) => ({default: m.NxdnPanel}))
);
const DmrPanel = lazy(() => import("../components/DmrPanel"));
const AisPanel = lazy(() => import("../components/AisPanel"));
const GpsPanel = lazy(() => import("../components/GpsPanel"));
const AdsbPanel = lazy(() =>
  import("../components/AdsbPanel").then((m) => ({default: m.AdsbPanel}))
);
export const DigitalPanels: React.FC = () => {
  const {
    hardware: {
      settings,
      active,
      busy,
      replay,
      receiver,
      recordLocked,
      source,
      playing,
      settingsRef,
      radio
    },
    display: {displaySettings},
    signals: {goes, nxdn, dmr, ais, metrics, gps, adsbQueue, sameSession},
    replayActions: {startIqReplay},
    reception: {stop},
    acquisition: {acquireSurvey},
    speech: {setDmrControls, setNxdnSpeechPreferences},
    tuning: {apply}
  } = useAnalyzer();

  return (
    <>
      {settings.decoder === "goes" && (
        <Suspense fallback={<p className="caption">Loading GOES receiver…</p>}>
          <GoesPanel
            archive={goes}
            settings={settings}
            active={active}
            busy={busy}
            replay={replay}
            onReplay={startIqReplay}
            onStop={stop}
          />
        </Suspense>
      )}
      {settings.decoder === "nxdn" && (
        <Suspense fallback={<p className="caption">Loading NXDN…</p>}>
          <NxdnPanel
            batch={nxdn}
            onSpeechPreferences={setNxdnSpeechPreferences}
            active={active}
            busy={busy || recordLocked}
            playing={playing}
            settings={source === "replay" ? displaySettings : settings}
            replay={replay}
            onReplay={startIqReplay}
            onStop={stop}
            onControls={setDmrControls}
            onApply={(options) =>
              apply({...settingsRef.current, nxdn: options})
            }
          />
        </Suspense>
      )}
      {settings.decoder === "dmr" && (
        <Suspense fallback={<p className="caption">Loading DMR…</p>}>
          <DmrPanel
            batch={dmr}
            receiver={receiver}
            onAcquire={acquireSurvey}
            fixed={
              recordLocked ||
              source === "replay" ||
              source === "test" ||
              receiver.canControl === false
            }
            playing={playing}
            onControls={setDmrControls}
            settings={source === "replay" ? displaySettings : settings}
            active={active}
            busy={busy || recordLocked}
            replay={replay}
            onApply={(options, tune) =>
              apply({...settingsRef.current, ...tune, dmr: options})
            }
            onReplay={startIqReplay}
            onStop={stop}
          />
        </Suspense>
      )}
      {settings.decoder === "ais" && (
        <Suspense
          fallback={<p className="caption">Loading AIS vessel tracker…</p>}
        >
          <AisPanel
            batch={ais}
            settings={settings}
            active={active}
            busy={busy}
            backlog={metrics.backlog}
            replay={replay}
            onApply={(options) =>
              apply({
                ...settingsRef.current,
                ais: options,
                channel:
                  options.channels === "both"
                    ? AIS_CENTER
                    : AIS_CHANNELS[options.channels],
                bandwidth: options.channels === "both" ? 75000 : 25000
              })
            }
            onReplay={startIqReplay}
            onStop={stop}
          />
        </Suspense>
      )}
      {settings.decoder === "gps" && (
        <Suspense
          fallback={<p className="caption">Loading GPS receiver panel…</p>}
        >
          <GpsPanel
            key={settings.gps.signal}
            batch={gps?.signal === settings.gps.signal ? gps : null}
            diagnostics={
              gps?.signal === settings.gps.signal
                ? radio.gpsDiagnostics
                : undefined
            }
            settings={settings}
            active={active}
            busy={busy}
            replay={replay}
            onApply={(options) =>
              apply(applyGpsOptions(settingsRef.current, options))
            }
            onReplay={startIqReplay}
            onStop={stop}
          />
        </Suspense>
      )}
      {settings.decoder === "adsb" && (
        <Suspense
          fallback={<p className="caption">Loading aircraft tracker…</p>}
        >
          <AdsbPanel
            queue={adsbQueue}
            session={sameSession}
            settings={settings}
            busy={busy}
            active={active}
            backlog={metrics.backlog}
            onSettings={(s) => void apply(s)}
            onReplay={startIqReplay}
            replay={replay}
            onStop={stop}
          />
        </Suspense>
      )}
    </>
  );
};
