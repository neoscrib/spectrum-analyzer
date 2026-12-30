import {lazy, Suspense} from "react";
import {Cpu} from "lucide-react";
import {AUDIO_RATE, FFT_SIZE, decoders} from "../model";
import {RadioControls} from "./RadioControls";
import {AppHeader} from "./AppHeader";
import {HeaderDialogs} from "./HeaderDialogs";
import {PageStatus} from "./PageStatus";
import {RfPlot} from "./RfPlot";
import {DigitalPanels} from "./DigitalPanels";
import {MeteorDecoder} from "./MeteorDecoder";
import {RadioPanels} from "./RadioPanels";
import {AudioControls} from "./AudioControls";
import {ProcessingControls} from "./ProcessingControls";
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
    speech: {transcription},
    hardware: {settings},
    display: {inputRate}
  } = useAnalyzer();

  return (
    <div className="app-shell">
      <AppHeader />
      <HeaderDialogs />
      <div className="workspace">
        <aside className="sidebar" aria-label="Radio controls">
          <RadioControls />
          <DecoderControls />
          <RfSettings />
          <ProcessingControls />
          <RecordingControls />
          <p className="sidebar-note">Decoding stays in this browser</p>
        </aside>
        <main>
          <PageStatus />
          <SignalMonitor />
          <RfPlot />
          <AudioControls />
          <DigitalPanels />
          <MeteorDecoder />
          <RadioPanels />
          <PresetControls />
          <Suspense
            fallback={
              <p className="caption">Loading transcription controls…</p>
            }
          >
            <TranscriptionPanel
              controller={transcription}
              supported={
                !!decoders.find((d) => d.id === settings.decoder)?.speechInput
              }
            />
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
    </div>
  );
};
