import {lazy, Suspense} from "react";
import {Cpu} from "lucide-react";
import {AUDIO_RATE, FFT_SIZE} from "../model";
import {RadioControls} from "./RadioControls";
import {AppHeader} from "./AppHeader";
import {HeaderDialogs} from "./HeaderDialogs";
import {PageStatus} from "./PageStatus";
import {RfPlot} from "./RfPlot";
import {DigitalPanels} from "./DigitalPanels";
import {MeteorDecoder} from "./MeteorDecoder";
import {RadioPanels} from "./RadioPanels";
import {DecoderControls} from "./DecoderControls";
import {RfSettings} from "./RfSettings";
import {RecordingControls} from "./RecordingControls";
import {PresetControls} from "./PresetControls";
import {SignalMonitor} from "./SignalMonitor";
import {FindSignal} from "./FindSignal";
import {useAnalyzer} from "./useAnalyzer";

const TranscriptionPanel = lazy(
  () => import("../components/TranscriptionPanel")
);
export const AnalyzerWorkspace: React.FC = () => {
  const {
    plotState: {phoneLayout},
    speech: {transcription},
    display: {inputRate}
  } = useAnalyzer();

  return (
    <div className="app-shell">
      <AppHeader />
      <HeaderDialogs />
      <main>
        <PageStatus />
        <div className="workspace">
          {phoneLayout && <RadioControls />}
          <div className="analyzer panel">
            <RfPlot />
            <DigitalPanels />
            <MeteorDecoder />
            <RadioPanels />
          </div>
          <aside className="sidebar">
            {!phoneLayout && <RadioControls />}
            <DecoderControls />
            <RfSettings />
            <RecordingControls />
          </aside>
          <PresetControls />
          <SignalMonitor />
        </div>
        <Suspense
          fallback={<p className="caption">Loading transcription controls…</p>}
        >
          <TranscriptionPanel controller={transcription} />
        </Suspense>
        <FindSignal />
        <footer className="app-footer">
          <span>
            <Cpu size={14} /> SDR + WebAssembly + Web Audio
          </span>
          <span>
            Power is relative dBFS, not calibrated dBm.{" "}
            <span className="footer-divider">/</span> {AUDIO_RATE / 1000} kHz
            audio · {((FFT_SIZE / inputRate) * 1000).toFixed(2)} ms FFT window
          </span>
        </footer>
      </main>
    </div>
  );
};
