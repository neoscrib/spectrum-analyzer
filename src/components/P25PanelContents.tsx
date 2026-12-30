import {CollapsibleSection} from "./CollapsibleSection";
import {useMemo, useState} from "react";
import {Radio} from "lucide-react";
import {P25Information} from "./P25Information";
import {P25NowPlaying} from "./P25NowPlaying";
import {audibleTalkgroup} from "../p25/audio";
import {useP25Reception} from "../p25/reception";
import {resolver} from "../p25/model";
import type {IP25PanelProps} from "./P25Panel";
import {useP25History} from "./useP25History";
import {P25RecentCalls} from "./P25RecentCalls";
import {P25AudioTiming} from "./P25AudioTiming";
import {P25Playlist} from "./P25Playlist";
import {P25Directory} from "./P25Directory";
import {P25Talkgroups} from "./P25Talkgroups";

interface IP25PanelContentsProps extends IP25PanelProps {}

export const P25PanelContents: React.FC<IP25PanelContentsProps> = ({
  mix,
  onMix,
  config,
  onChange,
  feed,
  generation,
  test,
  active,
  playing,
  control,
  onTune,
  sites,
  legacy
}) => {
  const {seen, network, recentCalls} = useP25History({
    config,
    test,
    legacy,
    generation,
    feed
  });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const resolve = useMemo(() => resolver(config), [config]);
  const status = feed.status;
  const fresh = useP25Reception(active, status);
  const audioGroups = new Set(
    fresh && playing
      ? status?.audioStreams
          ?.filter((s) => audibleTalkgroup(s.talkgroup, mix))
          .map((s) => s.talkgroup)
      : []
  );
  const signalStatus = () => {
    if (!active) {
      return "Stopped";
    }
    if (!fresh) {
      return "Waiting for receiver data";
    }
    if (status?.controlLocked) {
      return "Control locked";
    }
    return "Searching for control";
  };

  return (
    <CollapsibleSection
      className="p25-panel"
      aria-label="P25 Trunking decoder"
      title="Talkgroups & calls"
      header={
        <div className="p25-heading">
          <div>
            <div className="eyebrow">P25 Trunking · Phase I / II</div>
            <h2>
              <Radio size={18} /> Talkgroups & calls
            </h2>
          </div>
          <span
            className={`chip ${fresh && status?.controlLocked ? "p25-lock" : ""}`}
            role="status"
          >
            {signalStatus()}
          </span>
        </div>
      }
    >
      {test && (
        <div className="p25-test-note">
          GENERATED P25 IQ · Test IDs and vocoder data, not received radio
          traffic. Audio is a codec fixture, not speech.
        </div>
      )}
      <div className="p25-summary">
        <div>
          <span>System / WACN</span>
          <strong>
            {network.system ? network.system.toString(16).toUpperCase() : "—"} /{" "}
            {network.wacn ? network.wacn.toString(16).toUpperCase() : "—"}
          </strong>
        </div>
        <div>
          <span>RFSS / Site · NAC</span>
          <strong>
            {network.rfss || "—"} / {network.site || "—"} ·{" "}
            {network.nac ? network.nac.toString(16).toUpperCase() : "—"}
          </strong>
        </div>
        <div>
          <span>Control candidates · CRC valid / rejected</span>
          <strong data-testid="p25-valid">
            {status?.valid ?? 0} / {status?.invalid ?? 0}
          </strong>
          {status?.quality && (
            <small className="p25-quality" data-testid="p25-quality">
              {status.quality.validPerSecond.toFixed(1)} valid/s ·{" "}
              {status.quality.rejectedPercent === null
                ? "—"
                : status.quality.rejectedPercent.toFixed(1) + "%"}{" "}
              rejected · last {status.quality.seconds.toFixed(1)}s
            </small>
          )}
        </div>
      </div>
      <P25NowPlaying
        mix={mix}
        onMix={onMix}
        onVoiceLimit={(maxVoices) => onChange((c) => ({...c, maxVoices}))}
        fresh={fresh}
        status={status}
        config={config}
        control={control}
        active={active}
        playing={playing}
      />
      <P25RecentCalls
        recentCalls={recentCalls}
        active={active}
        generation={generation}
        resolve={resolve}
        config={config}
      />
      <P25AudioTiming feed={feed} />
      <p className="caption">
        Rejections are CRC-failed decode candidates, not measured bit errors or
        total lost messages. Compare recent valid blocks/s when adjusting
        reception.
      </p>
      <p className="caption">
        Clear Phase I C4FM and Phase II TDMA calls share the 2.4 MHz capture.
        Other grants stay visible. Auto-centering waits until playing calls are
        idle before retuning. Phase is selected automatically. Phase I CQPSK/LSM
        simulcast is not supported; encrypted audio is muted.
      </p>
      <P25Information
        information={feed.status?.information}
        events={feed.events}
        generation={generation}
        test={test}
        active={active}
      />
      <P25Playlist
        config={config}
        control={control}
        seen={seen}
        setNotice={setNotice}
        setError={setError}
        sites={sites}
        onTune={onTune}
        onChange={onChange}
      />
      <P25Talkgroups
        seen={seen}
        config={config}
        resolve={resolve}
        onChange={onChange}
        setError={setError}
        test={test}
        audioGroups={audioGroups}
      />
      <P25Directory
        config={config}
        setError={setError}
        onChange={onChange}
        setNotice={setNotice}
      />
      {error && (
        <p className="p25-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="p25-notice" role="status">
          {notice}
        </p>
      )}
    </CollapsibleSection>
  );
};
