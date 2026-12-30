import {lazy, Suspense} from "react";
import {MultiplexSpectrumView} from "../components/MultiplexSpectrumView";
import {RdsPanel} from "../components/RdsPanel";
import {WwvPanel} from "../components/WwvPanel";
import {P25Panel} from "../components/P25Panel";
import {Rtl433Panel} from "../components/Rtl433Panel";
import {OokPanel} from "../components/OokPanel";
import {NfmPanel} from "../components/NfmPanel";
import {useAnalyzer} from "./useAnalyzer";

const SamePanel = lazy(() =>
  import("../components/SamePanel").then((m) => ({default: m.SamePanel}))
);
export const RadioPanels: React.FC = () => {
  const {
    hardware: {
      settings,
      active,
      testSpeed,
      busy,
      replay,
      radio,
      setSettings,
      source,
      playing
    },
    signals: {
      wwv,
      wwvOrigin,
      sameQueue,
      sameSession,
      pendingRds,
      setRds,
      rds,
      rdsTest,
      rtlStatus,
      rtlProtocols,
      rtlMessages,
      rtlTest,
      rtlPending,
      setRtlMessages,
      ookStatus,
      ookCaptures,
      ookTest,
      ookPending,
      setOokCaptures,
      nfmFeed,
      nfmTest
    },
    replayActions: {startIqReplay},
    reception: {stop},
    plotState: {multiplex, plots, setPlots, multiplexOpen, setMultiplexOpen},
    tuning: {apply, tuneP25},
    p25: {
      primary,
      profiles,
      p25Mix,
      setP25Mix,
      p25Config,
      setP25Config,
      p25Feed,
      p25Generation,
      p25Test
    }
  } = useAnalyzer();

  return (
    <>
      {settings.decoder === "wwv" && (
        <WwvPanel
          status={wwv}
          active={active}
          test={wwvOrigin === "test"}
          testSpeed={testSpeed}
        />
      )}
      <Suspense fallback={null}>
        <SamePanel
          settings={settings}
          queue={sameQueue}
          sessionKey={sameSession}
          active={active}
          busy={busy}
          onReplay={startIqReplay}
          replay={replay}
          onStop={stop}
          onOptions={(same) => {
            radio.setSameOptions(same);
            setSettings((s) => ({...s, same}));
          }}
        />
      </Suspense>
      {settings.decoder === "wfm" && (
        <>
          <MultiplexSpectrumView
            data={multiplex}
            options={plots.multiplex}
            onOptionsChange={(multiplex) =>
              setPlots((p) => ({...p, multiplex}))
            }
            acceleration={settings.acceleration}
            active={active}
            test={source === "test"}
            expanded={multiplexOpen}
            onExpandedChange={setMultiplexOpen}
          />
          <RdsPanel
            status={rds}
            enabled={settings.rds}
            disabled={busy || source === "replay"}
            onEnabledChange={(enabled) => {
              radio.setWfmRds(enabled);
              pendingRds.current = null;
              setRds(null);
              setSettings((previous) => ({...previous, rds: enabled}));
            }}
            active={active}
            test={rdsTest}
          />
        </>
      )}
      {settings.decoder === "rtl433" && (
        <Rtl433Panel
          status={rtlStatus}
          protocols={rtlProtocols}
          messages={rtlMessages}
          options={settings.rtl433}
          active={active}
          test={rtlTest}
          busy={busy}
          onApply={(rtl433) => void apply({...settings, rtl433})}
          onClear={() => {
            rtlPending.current = [];
            setRtlMessages([]);
          }}
        />
      )}
      {settings.decoder === "ook" && (
        <OokPanel
          status={ookStatus}
          captures={ookCaptures}
          options={settings.ook}
          active={active}
          test={ookTest}
          busy={busy}
          onApply={(ook) => apply({...settings, ook})}
          onClear={() => {
            ookPending.current = [];
            setOokCaptures([]);
          }}
        />
      )}
      {settings.decoder === "nfm" && (
        <NfmPanel status={nfmFeed.status} active={active} test={nfmTest} />
      )}
      {settings.decoder === "p25" && (
        <P25Panel
          key={primary}
          sites={profiles.sites}
          legacy={primary === profiles.legacyPrimary}
          mix={p25Mix}
          onMix={setP25Mix}
          playing={playing}
          config={p25Config}
          onChange={setP25Config}
          feed={p25Feed}
          generation={p25Generation}
          test={p25Test}
          active={active}
          control={settings.channel}
          onTune={tuneP25}
        />
      )}
    </>
  );
};
