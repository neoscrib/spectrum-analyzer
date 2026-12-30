// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {act} from "@testing-library/react";
import type {SpeechAudio} from "../transcription/types";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("stops routing speech after unmount", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  const {radio} = model().hardware;
  const stop = vi.spyOn(radio, "setSpeechEnabled");
  const dispose = vi.spyOn(model().speech.transcription, "dispose");
  ui.unmount();
  expect(stop).toHaveBeenCalledWith(false);
  expect(dispose).toHaveBeenCalledOnce();
});

it("routes selected NXDN radios independently of P25 aliases and playback", () => {
  const {model} = mountAnalyzer();
  const {hardware, speech, p25} = model();
  const push = vi
    .spyOn(speech.transcription, "pushAudio")
    .mockImplementation(() => {});
  act(() =>
    p25.setP25Config((current) => ({
      ...current,
      rules: [{id: 42, group: "", name: "P25 dispatch", origin: "manual"}]
    }))
  );
  const packet: SpeechAudio = {
    receiver: {
      id: "nxdn:6:tg:42",
      label: "Talkgroup 42 · RAN 6",
      modulation: "NXDN48",
      frequencyHz: 438500000,
      source: "live",
      sourceRadioId: 1001,
      talkgroup: 42
    },
    streamId: "17",
    epoch: "1",
    startSeconds: 0,
    referenceMs: 1000,
    gate: true,
    samples: new Float32Array(640),
    channels: 1,
    sampleRate: 8000
  };
  const prefs = {
    defaultListen: true,
    privateCalls: true,
    listen: {},
    names: {},
    radios: {1001: "Unit A"}
  };
  speech.setNxdnSpeechPreferences(prefs);
  hardware.radio.onSpeech(packet);
  expect(push).toHaveBeenCalledWith({
    ...packet,
    receiver: {...packet.receiver, sourceRadioAlias: "Unit A"}
  });
  speech.setNxdnSpeechPreferences({...prefs, listen: {42: false}});
  hardware.radio.onSpeech(packet);
  expect(push).toHaveBeenCalledOnce();
  hardware.radio.onSpeech({
    ...packet,
    receiver: {...packet.receiver, id: "p25:42", modulation: "P25 Phase I"}
  });
  expect(push.mock.calls.at(-1)?.[0].receiver.label).toBe("P25 dispatch");
});
