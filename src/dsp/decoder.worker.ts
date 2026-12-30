import {drainReports} from "../gpu/runtime";
import {decoderTransfers} from "./decoder-events";
import {liveInput, type DecoderInput} from "../meteor/model";
import type {Settings} from "../model";
import {createDecoder, type DecoderPlugin} from "./plugins";
import type {DecoderRequest, DecoderReply} from "./decoder-protocol";
import {createTestSource, type TestSource} from "./test-source";

let settings: Settings;
let decoder: DecoderPlugin | undefined;
let source: TestSource | undefined;
let configuration: Extract<DecoderRequest, {type: "configure"}>;
let input: DecoderInput = liveInput;
let expectedSample: number | undefined;
let loading = Promise.resolve();
self.onmessage = ({data}: MessageEvent<DecoderRequest & {id: number}>) => {
  loading = loading
    .then(async () => {
      switch (data.type) {
        case "speech-options":
          configuration = {...configuration, speech: data.enabled};
          decoder?.setSpeechEnabled?.(data.enabled);
          break;
        case "same-options":
          // Optional WASM download must not block the live IQ request queue.
          // Adapter epochs cancel stale loads when disabled or disposed.
          void decoder?.setSameOptions?.(data.options);
          settings = {...settings, same: data.options};
          break;
        case "configure":
          if (
            settings?.decoder !== data.settings.decoder ||
            settings?.gps?.signal !== data.settings.gps?.signal ||
            settings?.nxdn?.ran !== data.settings.nxdn?.ran
          ) {
            source?.dispose?.();
            source = undefined;
          }
          configuration = data;
          input = data.input ?? liveInput;
          expectedSample = undefined;
          decoder?.dispose();
          decoder = undefined;
          decoder = await createDecoder(
            data.settings,
            data.policy,
            data.monitor,
            input
          );
          settings = data.settings;
          decoder?.setMultiplexEnabled?.(data.multiplex, data.multiplexOptions);
          decoder?.setSpeechEnabled?.(data.speech ?? false);
          break;
        case "meteor-bias":
          decoder?.setMeteorBias?.(data.command);
          if (data.command.action === "apply") {
            settings = {
              ...settings,
              meteor: {
                ...settings.meteor,
                frequencyBiasHz: data.command.biasHz
              }
            };
            if (input.replay) {
              input = {
                ...input,
                replay: {
                  ...input.replay,
                  frequencyOffsetHz: data.command.biasHz
                }
              };
            }
          }
          if (data.command.action === "auto") {
            settings = {
              ...settings,
              meteor: {...settings.meteor, autoBias: data.command.enabled}
            };
            if (input.replay) {
              input = {
                ...input,
                replay: {...input.replay, autoBias: data.command.enabled}
              };
            }
          }
          break;
        case "wfm-multiplex":
          decoder?.setMultiplexEnabled?.(data.enabled, data.options);
          break;
        case "wfm-stereo":
          decoder?.setStereoEnabled?.(data.enabled);
          settings = {...settings, stereo: data.enabled};
          break;
        case "wfm-rds":
          decoder?.setRdsEnabled?.(data.enabled);
          settings = {...settings, rds: data.enabled};
          break;
        case "recenter":
          if (!decoder?.recenter) {
            throw Error(
              "This decoder cannot preserve state while recentering."
            );
          }
          decoder.recenter(data.settings);
          settings = data.settings;
          break;
        case "p25-policy":
          decoder?.setPolicy?.(data.policy);
          break;
        case "nfm-hold":
          decoder?.setHold?.(data.holdId);
          break;
        case "test":
        case "process": {
          const iq =
            data.type === "test"
              ? (source ??= await createTestSource(
                  settings.decoder,
                  settings.nxdn?.ran
                )).process(settings.center)
              : new Uint8Array(data.data);
          if (
            (settings.decoder === "nxdn" ||
              settings.decoder === "dmr" ||
              settings.decoder === "meteor" ||
              settings.decoder === "goes") &&
            expectedSample !== undefined &&
            expectedSample !== data.firstSample
          ) {
            decoder?.dispose();
            decoder = await createDecoder(
              settings,
              configuration.policy,
              configuration.monitor,
              input
            );
            decoder?.setSpeechEnabled?.(configuration.speech ?? false);
          }
          let events;
          if (iq.length === 0 && decoder?.finish) {
            events = decoder.finish();
          } else if (decoder?.processAsync) {
            events = await decoder.processAsync(iq, data.firstSample);
          } else {
            events = decoder?.process(iq, data.firstSample) ?? [];
          }
          const stride = () => {
            if (input.format === "cu8") {
              return 2;
            }
            if (input.format === "cs16") {
              return 4;
            }
            return 8;
          };
          expectedSample = data.firstSample + iq.byteLength / stride();
          const block = {
            acceleration: drainReports(),
            data: iq.buffer as ArrayBuffer,
            events,
            gps: iq.length ? decoder?.gpsDiagnostics?.() : undefined
          };
          postMessage(
            {type: "done", id: data.id, block} satisfies DecoderReply,
            [block.data, ...decoderTransfers(events)]
          );
          return;
        }
      }
      postMessage({type: "done", id: data.id} satisfies DecoderReply);
    })
    .catch((error) =>
      postMessage({
        type: "error",
        id: data.id,
        message: error instanceof Error ? error.message : String(error)
      } satisfies DecoderReply)
    );
};
