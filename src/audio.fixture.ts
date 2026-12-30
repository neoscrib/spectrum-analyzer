import {readFileSync} from "node:fs";
import vm from "node:vm";

interface TestPlayer {
  port: {onmessage: (event: {data: unknown}) => void};
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
  issues: {kind: string}[];
  count: number;
  mixer: {
    clock: number;
    position: () => number;
    streams: Map<number, {end: number}>;
  };
}

type Processor = new () => TestPlayer;

export function player(rate: number): TestPlayer {
  let Class: Processor | undefined;
  class AudioWorkletProcessor {
    issues: unknown[] = [];
    port = {
      onmessage: (_event: {data: unknown}) => {},
      postMessage: (issue: unknown) => this.issues.push(issue)
    };
  }
  const context = vm.createContext({
    AudioWorkletProcessor,
    Float32Array,
    Math,
    sampleRate: rate,
    registerProcessor: (_name: string, type: Processor) => {
      Class = type;
    }
  });
  vm.runInContext(readFileSync("public/audio-worklet.js", "utf8"), context);
  if (!Class) {
    throw Error("Audio worklet did not register a processor.");
  }
  return new Class();
}

export const call = (
  p: TestPlayer,
  id: number,
  start: number,
  frames: number,
  hz: number,
  level = 0.2,
  captureFrame = start + 9600 // Phase I LDU plus 20 ms to the end of the IQ block.
): void => {
  const samples = Float32Array.from(
    {length: frames * 2},
    (_, n) =>
      level * Math.sin((2 * Math.PI * hz * (start + Math.floor(n / 2))) / 48000)
  );
  p.port.onmessage({
    data: {
      type: "p25-audio",
      id,
      talkgroup: id,
      startFrame: start,
      captureFrame,
      samples
    }
  });
};

export const render = (
  p: TestPlayer,
  frames: number
): readonly [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] => {
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  p.process([], [[left, right]]);
  return [left, right] as const;
};

export const amplitude = (
  samples: Float32Array,
  hz: number,
  rate = 48000
): number => {
  let re = 0;
  let im = 0;
  for (const [n, sample] of samples.entries()) {
    re += sample * Math.cos((2 * Math.PI * hz * n) / rate);
    im += sample * Math.sin((2 * Math.PI * hz * n) / rate);
  }
  return (2 * Math.hypot(re, im)) / samples.length;
};

export const packet = (
  p: TestPlayer,
  id: number,
  start: number,
  captureFrame: number,
  length = 8640,
  concealedFrames = 0
): void => {
  p.port.onmessage({
    data: {
      type: "p25-audio",
      id,
      talkgroup: id,
      startFrame: start,
      captureFrame,
      concealedFrames,
      samples: new Float32Array(length * 2).fill(0.125)
    }
  });
};
