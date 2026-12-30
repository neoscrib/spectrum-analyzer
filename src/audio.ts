import type {DmrControls, DmrAudioChunk} from "./dmr/model";
import {
  type P25AudioChunk,
  type P25AudioIssue,
  type P25Policy,
  policyBitmap
} from "./p25/model";

import {DEFAULT_P25_MIX, type P25Mix} from "./p25/audio";

export class BrowserAudio {
  onP25Timing?: (issue: P25AudioIssue) => void;
  private context: AudioContext | undefined;
  private node: AudioWorkletNode | undefined;
  private gain: GainNode | undefined;
  private volume = 0.5;
  private enabled = false;
  private mix: P25Mix = DEFAULT_P25_MIX;
  private p25Enabled?: Uint8Array;
  private dmr?: DmrControls;
  setDmrControls(controls: DmrControls): void {
    this.dmr = controls;
    this.node?.port.postMessage({type: "dmr-controls", controls});
  }
  async start(): Promise<void> {
    if (!this.context) {
      const context = new AudioContext({latencyHint: "interactive"});
      this.context = context;
      // resume synchronously from the Play audio gesture, before addModule awaits.
      const resumed = context.resume();
      try {
        await context.audioWorklet.addModule(
          `${import.meta.env.BASE_URL}audio-worklet.js`
        );
        this.node = new AudioWorkletNode(context, "spectrum-audio", {
          outputChannelCount: [2]
        });
        this.node.port.onmessage = ({data}) => {
          if (this.enabled && data?.type === "p25-timing") {
            this.onP25Timing?.(data);
          }
        };
        this.node.port.postMessage({type: "p25-mix", mix: this.mix});
        if (this.dmr) {
          this.setDmrControls(this.dmr);
        }
        if (this.p25Enabled) {
          this.node.port.postMessage({
            type: "p25-policy",
            enabled: this.p25Enabled
          });
        }
        this.gain = context.createGain();
        this.gain.gain.value = this.volume;
        this.node.connect(this.gain).connect(context.destination);
        await resumed;
      } catch (e) {
        await this.close();
        throw e;
      }
    } else {
      await this.context.resume();
    }
    // A completed replay leaves its final frames queued. A new session
    // starts its capture clock at zero and needs a fresh mixer timeline.
    if (!this.enabled) {
      this.clear();
    }
    this.enabled = true;
  }
  push(samples: Float32Array, stream?: P25AudioChunk | DmrAudioChunk): void {
    if (this.enabled && samples.length) {
      this.node?.port.postMessage(
        stream
          ? {
              type: "dmrSlot" in stream ? "dmr-audio" : "p25-audio",
              samples,
              ...stream
            }
          : samples,
        [samples.buffer]
      );
    }
  }
  setP25Mix(mix: P25Mix): void {
    this.mix = mix;
    this.node?.port.postMessage({type: "p25-mix", mix});
  }
  setP25Policy(policy: P25Policy): void {
    this.p25Enabled = policyBitmap(policy);
    this.node?.port.postMessage({
      type: "p25-policy",
      enabled: this.p25Enabled
    });
  }
  setVolume(value: number): void {
    this.volume = value;
    this.gain?.gain.setTargetAtTime(value, this.context!.currentTime, 0.015);
  }
  clear(): void {
    this.node?.port.postMessage("clear");
  }
  // Let the worklet play the final queued frames at natural replay EOF.
  finish(): void {
    this.enabled = false;
  }
  pause(): void {
    this.enabled = false;
    this.clear();
  }
  async close(): Promise<void> {
    this.enabled = false;
    await this.context?.close();
    this.context = undefined;
    this.node = undefined;
    this.gain = undefined;
  }
}
