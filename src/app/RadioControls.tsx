import {AccelerationControl} from "../components/AccelerationControl";
import {FlaskConical, Power, Radio, Square, Usb} from "lucide-react";
import {CollapsibleSection} from "../components/CollapsibleSection";
import {SAMPLE_RATE} from "../model";
import {ReceiverSource} from "../components/ReceiverSource";
import {useAnalyzer} from "./useAnalyzer";

export const RadioControls: React.FC = () => {
  const {
    hardware: {
      source,
      busy,
      sourceOptions,
      settings,
      receiver,
      receiverInfo,
      active,
      setSettings,
      replayView
    },
    plotState: {receiverOpen, setReceiverOpen},
    sources: {chooseCaptureRate, chooseSource},
    speech: {speechEnabled},
    display: {inputRate},
    reception: {stop, start}
  } = useAnalyzer();
  const sourceName = () => {
    if (source === "replay") {
      return "replay";
    }
    if (source === "test") {
      return "test signal";
    }
    return "receiver";
  };
  const connectLabel = () => {
    if (busy) {
      return "Connecting…";
    }
    if (sourceOptions.kind === "rtl") {
      return "Connect RTL-SDR";
    }
    if (sourceOptions.kind === "hackrf") {
      return "Connect HackRF";
    }
    if (sourceOptions.kind === "spyserver") {
      return "Connect SpyServer";
    }
    return "Connect SDR bridge";
  };
  const testLabel = () => {
    if (settings.decoder === "dmr") {
      return "Try DMR test signal";
    }
    if (settings.decoder === "ais") {
      return "Try AIS test signal";
    }
    if (settings.decoder === "gps") {
      return "Try GPS acquisition test";
    }
    if (settings.decoder === "adsb") {
      return "Try ADS-B test signal";
    }
    if (settings.decoder === "meteor") {
      return "Try Meteor noise test signal";
    }
    if (settings.decoder === "rtl433") {
      return "Try rtl_433 test signal";
    }
    if (settings.decoder === "ook") {
      return "Try OOK / ASK test signal";
    }
    if (settings.decoder === "nfm") {
      return "Try NFM test signal";
    }
    if (settings.decoder === "p25") {
      return "Try P25 Trunking test signal";
    }
    if (settings.decoder === "wwv") {
      return "Try WWV test signal";
    }
    if (settings.decoder === "am") {
      return "Try AM test signal";
    }
    if (settings.decoder === "goes") {
      return "Try GOES test signal";
    }
    return "Try FM test signal";
  };

  return (
    <CollapsibleSection
      className="panel receiver-panel"
      title="Receiver"
      expanded={receiverOpen}
      onExpandedChange={setReceiverOpen}
      aria-label="Receiver"
      header={
        <div className="panel-title">
          <h2>
            <Usb size={17} /> Receiver
          </h2>
          <span className="chip">{receiver.transport.toUpperCase()}</span>
        </div>
      }
    >
      <div className="receiver-details">
        <div className="device-icon">
          <Radio size={24} />
        </div>
        <div>
          <strong>{receiver.name}</strong>
          <span>
            {(receiver.minHz / 1e6).toFixed(2)}–
            {(receiver.maxHz / 1e6).toFixed(2)} MHz
          </span>
        </div>
      </div>
      <ReceiverSource
        rate={settings.sampleRate}
        onRateChange={chooseCaptureRate}
        known={
          (!!receiverInfo && receiverInfo.sampleRate === settings.sampleRate) ||
          sourceOptions.kind === "rtl"
        }
        options={sourceOptions}
        info={receiver}
        disabled={active || busy}
        onChange={chooseSource}
      />
      <AccelerationControl
        value={settings.acceleration}
        speechEnabled={speechEnabled}
        disabled={active || busy || speechEnabled}
        onChange={(acceleration) => setSettings((s) => ({...s, acceleration}))}
      />
      <div className="capture-row">
        <span>Stream rate</span>
        <strong>
          {(inputRate / 1e6).toFixed(inputRate === SAMPLE_RATE ? 1 : 4)}{" "}
          <small>MSPS</small>
        </strong>
      </div>
      <p className="caption">
        {replayView
          ? "Recorded sample rate."
          : "Actual stream rate; device rate is shown above."}{" "}
        Display span and decoder bandwidth are independent.
      </p>
      {active ? (
        <button
          className="button stop-button"
          disabled={busy}
          onClick={() => void stop()}
        >
          <Square size={15} fill="currentColor" /> Stop {sourceName()}
        </button>
      ) : (
        <>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void start("live")}
          >
            <Power size={17} />
            {connectLabel()}
          </button>
          <button
            className="button test-button"
            disabled={busy || settings.sampleRate !== SAMPLE_RATE}
            onClick={() => void start("test")}
          >
            <FlaskConical size={15} /> {testLabel()}
          </button>
        </>
      )}
    </CollapsibleSection>
  );
};
