import {report as reportAcceleration} from "../gpu/runtime";
import {addBatch} from "../goes/archive";
import {SAMPLE_RATE} from "../model";
import type {Frame, DecoderEvent} from "../types";
import type {ReceiverState} from "./useReceiverState";
import type {DecoderState} from "./useDecoderState";
import type {P25State} from "./useP25State";
import type {PlotState} from "./usePlotState";

interface FrameTargets {
  hardware: ReceiverState;
  signals: DecoderState;
  p25: P25State;
  plotState: PlotState;
}

const retain = <T>(queue: T[], value: T, limit: number) => {
  queue.push(value);
  if (queue.length > limit) {
    queue.shift();
  }
};

const message = (
  {hardware, signals, p25}: FrameTargets,
  event: Extract<DecoderEvent, {type: "message"}>
) => {
  if (event.protocol === "p25") {
    p25.p25Pending.current.push(event.event);
    return;
  }
  const settings = hardware.settingsRef.current;
  const test = hardware.sourceRef.current === "test";
  const receivedAt = new Date().toISOString();
  const frequency = settings.channel;
  const bandwidth = settings.bandwidth;
  if (event.protocol === "rtl433") {
    retain(
      signals.rtlPending.current,
      {
        id: ++signals.rtlId.current,
        receivedAt,
        source: test ? "test" : "live",
        frequency,
        bandwidth,
        data: event.data,
        raw: event.raw
      },
      300
    );
    return;
  }
  retain(
    signals.ookPending.current,
    {
      ...event.burst,
      id: ++signals.ookId.current,
      frequency,
      bandwidth,
      options: {...settings.ook},
      test,
      receivedAt
    },
    100
  );
};

type Telemetry = Extract<DecoderEvent, {type: "telemetry"}>;

const telemetry = (
  {signals: s, p25, hardware}: FrameTargets,
  event: Telemetry
) => {
  switch (event.protocol) {
    case "adsb":
      return retain(s.adsbQueue.current, event.batch, 8);
    case "meteor":
      s.setMeteorStatus(event.status);
      return s.setMeteorConstellation(event.constellation);
    case "wfm":
      if (event.rds) {
        s.pendingRds.current = event.rds;
      }
      return;
    case "rtl433":
      s.rtlLatest.current = event.status;
      if (event.status.protocols) {
        s.setRtlProtocols(event.status.protocols);
      }
      return;
    case "goes":
      return s.setGoes((old) => addBatch(old, event.batch));
    case "nxdn":
      return s.setNxdn(event.batch);
    case "dmr":
      if (event.batch.discovery) {
        return hardware.surveySink.current?.(event.batch.discovery);
      }
      if (!hardware.surveySink.current) {
        s.setDmr(event.batch);
      }
      return;
    case "ais":
      return s.setAis(event.batch);
    case "gps":
      return s.setGps(event.batch);
    case "ook":
      s.ookLatest.current = event.status;
      return;
    case "p25":
      p25.p25Status.current = event.status;
      p25.p25ReceivedAt.current = performance.now();
      return;
    case "nfm":
      s.nfmStatus.current = event.status;
      return;
  }
};

const playback = (
  {audio, sourceRef, settingsRef, speedRef}: ReceiverState,
  event: Extract<DecoderEvent, {type: "audio"}>
) => {
  if (
    sourceRef.current === "test" &&
    settingsRef.current.decoder === "wwv" &&
    speedRef.current > 1
  ) {
    return;
  }
  audio.push(event.samples, event.nxdn ?? event.dmr ?? event.p25);
};

const route = (targets: FrameTargets, event: DecoderEvent) => {
  const {signals, plotState, hardware} = targets;
  switch (event.type) {
    case "telemetry":
      return telemetry(targets, event);
    case "message":
      return message(targets, event);
    case "same":
      signals.sameQueue.current.push(event.batch);
      return;
    case "reset":
      return signals.resetMeteor();
    case "image":
      signals.meteorStore.current.merge(event.image);
      return signals.setMeteorImages(signals.meteorStore.current.images());
    case "spectrum":
      if (plotState.multiplexVisible.current) {
        plotState.multiplex.current = event.multiplex;
      }
      return;
    case "selection":
      return hardware.audio.clear();
    case "audio":
      return playback(hardware, event);
    case "timecode":
      signals.lastWwv.current = event.status;
      return;
    case "activity":
      signals.nfmPending.current.push(event.event);
      return;
    case "speech-audio":
    case "sync":
      // Speech is consumed by the radio layer. WWV sync is included in the timecode.
      return;
  }
};

// Batch UI updates with the monitor. Audio and the plots never wait for this tick.
const publishPending = ({signals: s, p25}: FrameTargets) => {
  s.flushRtl();
  if (s.pendingRds.current) {
    s.setRds(s.pendingRds.current);
    s.pendingRds.current = null;
  }
  if (s.lastWwv.current) {
    s.setWwv(s.lastWwv.current);
  }
  if (s.ookLatest.current) {
    s.setOokStatus(s.ookLatest.current);
  }
  if (s.ookPending.current.length) {
    const captures = s.ookPending.current.splice(0);
    s.setOokCaptures((old) => [...old, ...captures].slice(-100));
  }
  if (p25.p25Status.current) {
    p25.setP25Feed({
      status: p25.p25Status.current,
      events: p25.p25Pending.current.splice(0),
      timing: p25.p25Timing.current
    });
  }
  if (s.nfmStatus.current) {
    s.setNfmFeed({
      status: s.nfmStatus.current,
      events: s.nfmPending.current.splice(0)
    });
  }
};

export const createFrameHandler = (
  targets: FrameTargets
): ((frame: Frame, backlog: number) => void) => {
  let last = 0;
  let samples = 0;
  return (frame, backlog) => {
    frame.acceleration?.forEach(reportAcceleration);
    if (frame.spectrum && targets.plotState.spectrumVisibleRef.current) {
      targets.hardware.fft.current = frame.spectrum;
    }
    let stereo = false;
    for (const event of frame.events) {
      route(targets, event);
      if (event.type === "telemetry" && event.protocol === "wfm") {
        stereo = event.stereo;
      }
    }
    samples += frame.samples;
    if (performance.now() - last <= 180) {
      return;
    }
    const durationMs =
      (frame.samples / (frame.sampleRate ?? SAMPLE_RATE)) * 1000;
    targets.signals.setMetrics({
      rms: frame.rms,
      clipping: frame.clipping,
      cpu: durationMs ? (frame.elapsed / durationMs) * 100 : 0,
      backlog,
      samples,
      stereo
    });
    publishPending(targets);
    last = performance.now();
  };
};
