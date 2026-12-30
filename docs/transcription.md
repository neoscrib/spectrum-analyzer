# Local radio transcription

Select AM, WFM, NFM, WWV, NXDN48 or P25, then open **Local transcription** to choose
settings and enable it. Switching to another decoder keeps an active session
accessible so you can finish a download or disable transcription. It starts disabled
on every page load. The default is **base.en**, two inference threads, and
optional Silero VAD enabled at a conservative 0.35 threshold. No microphone,
loopback capture, inference service, account or credentials are used.
Radio audio and transcripts are never uploaded by this implementation.

## Models and offline use

Expand **Models & transcription settings**. Choose a speech model and thread count under **Whisper**. For voice activity detection, enable **Use Silero VAD** and adjust the threshold under **Voice detection**. Each section indicates whether the model is available offline. **Import .bin** checks a local file against the selected Whisper model. **On this device** lists stored models and lets you remove unused ones.

Use **Initial prompt** for names, call signs and local vocabulary. Expand **Transmission boundaries** for timing and gating or **Receiver preferences** to override the prompt for a channel. Checking **Save transcript history on this device** reveals retention and storage limits. Choose **Apply transcription settings** to save your changes.

Six models are offered: tiny.en, base.en, small.en, and each model's q5_1
quantization. Their approximate download sizes are 74/141/465 MiB unquantized
and 31/57/181 MiB quantized. VAD adds 0.85 MiB. Models download **only** after
enable or an explicit download request, from Hugging Face's official ggml
repositories, with credentials omitted. Downloads and cache reads verify byte
length and SHA-256 against `src/transcription/models.ts`. URLs include immutable
repository revisions; redirects to the publisher's artifact storage are normal.

Model weights live in IndexedDB `spectrum-speech-models`, separate from the app
service worker and transcripts. Switching models disposes the old model and
worker before loading the replacement; disabling transcription releases inference
and preparation workers. Cached models can be deleted while not in use. A local
model `.bin` can be imported into the selected slot after the same integrity check.
Initialization errors suggest freeing memory, storage, or choosing a smaller model.

For fully offline use, save the installed app's offline files using its existing
offline controls, then cache the chosen Whisper and VAD models while online.
Cache the VAD model even if Whisper is already cached. Browser storage eviction,
private browsing, clearing site data, changing origin, or switching browsers can
remove stored models. Export important transcripts independently. No raw audio
is persisted by transcription, including its local WAV benchmark input.

## Audio and worker architecture

```mermaid
flowchart LR
    SDR[Receiver / IQ replay] --> Capture[Capture worker: FFT and IQ routing]
    Capture --> Decoder[Selected decoder worker]
    Decoder --> PCM[Demodulated PCM]
    PCM --> Playback[AudioWorklet and playback gain/mute]
    PCM --> Preparation[Speech preparation worker]
    Preparation --> Queue[Bounded application queue]
    Queue --> Inference[Whisper inference worker and pthread pool]
    Inference --> Events[Typed transcript events]
    Events --> UI[History, filters, exports]
    Events --> Storage[Optional text-only IndexedDB]
```

The existing source, capture/decoder workers, lazy WASM module loading,
RF sample clock, and BrowserAudio playback remain in charge of reception.
Transcription taps PCM before BrowserAudio applies playback enable/mute or gain:

| Decoder | Speech input | Boundaries / identity |
| --- | --- | --- |
| NFM | 24 kHz mono discriminator tap, shared with SAME without taking the buffer twice | Existing RF/code squelch; one receiver per preset, including parallel bank receivers |
| NXDN48 | Original 8 kHz mono AMBE+2 voice before playback mixing | Each clear call has a separate stream. Receiver preferences follow a talkgroup or individual destination within a RAN across frequencies. |
| P25 Trunking | Original 8 kHz mono decoded voice, before playback interpolation/mixing | Selected clear calls only; talkgroup receiver and distinct stream assignment ID / TDMA slot |
| AM / WFM / WWV | Existing 48 kHz stereo demodulated PCM | Stereo averaged to mono; configurable energy gate plus optional VAD |

For NXDN48, choose **Enable transcription** and wait for **ready**. The RAN filter
and **Talkgroups & listening** determine which clear calls reach transcription.
Speaker playback, channel mute, solo, gain and pan are independent. Live reception
and normal IQ replay supply voice. Fast replay and privacy-marked calls supply none.
Each transcript records the actual frequency, RAN, destination and source radio.
Search by source ID or alias, including aliases saved before the call.

Muted or soloed playback does not suppress an allocated P25 Trunking voice stream's
transcription. Listen policies and the native simultaneous-voice limit still
control which calls exist; unavailable or encrypted audio is not transcribed.
NFM and SAME can operate together. Receive-only data decoders do not produce
speech. WFM's multiplex data is not speech input.

The preparation worker performs a streaming 95-tap windowed-sinc, fractional
phase anti-alias filter and rate conversion to normalized mono float32 at 16 kHz.
Its known 47-input-sample delay is included in timestamp mapping. No intermediate
WAV is created for live audio. Dedicated speech buffers transfer ownership;
generic stereo playback buffers are copied once so playback retains ownership.
RF timestamps describe host/sample-clock timing, not calibrated hardware time.
Available channel power is explicitly **dBFS**, never relabeled dBm.

## Transmission rules and scheduling

The continuously maintained circular pre-roll defaults to 500 ms. RF squelch
is primary when available; otherwise the default energy gate is −45 dBFS.
Gate-open activity must total 300 ms; post-roll is 750 ms, plus configurable
hang. Short pauses/chatter remain in one transmission. The maximum chunk is
30 seconds with 1 second overlap. Consecutive chunks share the transmission ID;
exact overlapping runs of at least two words are removed from the displayed
text. Different wording cannot be reliably reconciled and is not silently guessed.
Segment timestamps/metrics remain model outputs and may cover overlapping audio.

Changing tuning, receiver/source, rate, or modulation flushes the old input;
sample discontinuities start fresh resampler and segmenter contexts. Digital
voice only supplies audio while decoding a call. When those samples stop, the
stream ends after the configured timeout, with its endpoint at the last observed
PCM sample rather than an invented RF post-roll. Retunes never combine channels.

Completed chunks enter one FIFO shared by receivers and one initialized Whisper
context. Limits: **8 waiting chunks or 120 seconds of waiting audio**, plus one
active chunk. Overflow drops the **newest** chunk and emits an explicit dropped
event/status/counter. Up to 32 PCM stream contexts, 200 in-memory transcript rows,
64,000 display characters per transmission, and bounded segment metadata prevent
indefinite growth. Turning transcription off cancels waiting and active inference.
The preparation-worker transport is separately capped at 128 packets / 4 MiB;
overflow reports PCM preparation drops and the next sample discontinuity starts
a fresh segment, without stalling reception.
Active cancellation terminates the inference worker; it cannot retain that native
context. A later enable reloads the verified cached model. A provider failure
marks the affected chunk failed, disposes its context, and initializes a fresh
context before the next queued request.

Whisper uses English transcription, greedy sampling, temperature zero, no
cross-transmission context, no translation, and optional global/per-receiver
initial vocabulary prompts (2,000 characters max). Silero supplements the gate:
it can reject a whole no-speech chunk before expensive Whisper inference, but
does not cut out weak words within an accepted chunk. Turning VAD off leaves
Whisper's own no-speech/log-probability rules in effect. Noise can still produce
incorrect text. Model average token log probability and no-speech probability
are actual model outputs, **not** calibrated confidence or RF signal quality.

## History, controls, and events

History shows the newest transmission first by start time. **Follow latest**
keeps the list at the top. Scroll down to pause following, then check it again
to return to the newest transmission. Expand a row to see its full local date
and time, processing times, signal level, IQ filename and model metrics when
available. Search and receiver, frequency and time filters apply to the list,
clipboard and exports. Copied text and JSON/text exports stay oldest first.
Expand settings for model management, threads, VAD, prompts, boundary timing,
receiver inclusion, and optional persistence. Apply settings explicitly. Saving
history is off by default. When enabled, `spectrum-speech-history` stores only text
and metadata, defaults to seven days / 10 MiB, and caps stored rows at 1,000.
Expiration is checked on load/save and each minute while persistence is enabled.
Age is time **saved**, so an old IQ replay is not immediately expired. Clear
history also deletes stored rows. Disabling persistence leaves existing saved
history available for explicit deletion or expiry at the next persistence check.
Enabling persistence also saves the currently visible completed history.

The application records IQ, not demodulated audio. Transcripts snapshot the
current IQ recording/replay filename where available. This is an association,
not a claim of sample-exact alignment with a separate audio recording.

`TranscriptionController.onEvent(listener)` exposes `TranscriptionEvent` to
consumers without importing React, Whisper, or worker internals. Events include
transmission.started/completed, transcription.queued/started/completed/failed/
dropped, and model.loading/ready/error. Events carry receipt time, RF transmission
times, captured receiver metadata, and result/error data where applicable.
Transcription completion events describe processed chunks, with cumulative text
under a stable logical transmission ID; `transmission.completed` closes capture.
Callbacks must return quickly. The returned function unsubscribes. No external
event sinks or future semantic/notification systems are implemented.

To add a provider, implement `TranscriptionProvider` in a separate module:
`initialize(config, signal)`, `transcribe(request, signal)`, and `dispose()`.
Inject it into `TranscriptionController` instead of the default
`WhisperWasmProvider`. Requests contain owned 16 kHz mono PCM, metadata and prompt;
results contain text, timed segments and genuine provider metrics. Preserve
abort handling, context isolation, cleanup and buffer ownership. Scheduling,
receiver preparation, history and external event subscribers can remain unchanged.

## Browser isolation and compatibility

WASM SIMD and a secure context (HTTPS or localhost) are required; model integrity
uses Web Crypto. The threaded engine additionally needs SharedArrayBuffer and
cross-origin isolation. Both Vite and Go's static server send:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
Permissions-Policy: usb=(self)
```

The [receiver acceleration setting](acceleration.md) also controls inference.
The optional WebGPU engine needs a hardware adapter and WebAssembly JavaScript
Promise Integration (JSPI). It uses the same offline weights and speech worker.
Automatic runs a short calibration on first loading a model. Prefer GPU skips
calibration. When a GPU worker fails, the provider reloads the cached model
and retries the current clip on CPU. Silero stays on CPU in all modes.

The single-thread CPU fallback uses ordinary
memory and works without SharedArrayBuffer; the pthread build uses shared memory.
Without isolation or if threaded engine loading fails, the provider loads the
single-thread engine and reports the fallback. Requested threads are 1–8;
the initial default is two to leave CPU capacity for reception. Unsupported SIMD
fails clearly without changing receiver operation.

`credentialless` permits public cross-origin no-CORS resources such as OSM tiles
without sending credentials. Fonts and decoder resources are self-hosted. Public
model downloads use CORS. Existing same-origin backend API/WebSocket paths and
WebUSB permissions remain unchanged. COOP separates cross-origin popup opener
relationships; this app has no popup authentication flow. A reverse proxy must
preserve these headers. Browsers that cannot establish isolation still use the
single-thread path. Worker + SIMD support, storage quota, and available RAM remain
requirements; browser support does not imply acceptable performance on a phone.
See [Emscripten pthread guidance](https://emscripten.org/docs/porting/pthreads.html)
and [COEP behavior](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy).

## Build and validation

The shipped glue/WASM artifacts are versioned; normal frontend/Docker builds do
not need Emscripten or weights. To rebuild, use Emscripten **7.0.0**, Node,
CMake ≥3.20 (validated with 4.1.3), Ninja (validated with 1.13.0), curl and tar:

```sh
source /path/to/emsdk/emsdk_env.sh
npm run build:whisper
npm run test:whisper-artifacts
npm run build
```

The build downloads and verifies whisper.cpp v1.9.6, commit
`96ec4d9823e9d0211944172da35f9f29134af990`, archive SHA-256
`4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7`.
It gates upstream's unconditional Emscripten pthread flags for the fallback,
compiles SIMD at -O3, disables OpenMP/BLAS/filesystem, and builds all three modes.
The WebGPU build uses ggml's WebGPU backend and Emscripten's emdawnwebgpu
port. Emscripten can download that port during the first build.
No Python runtime is used by the app or inference. Emscripten's own build tooling
may require Python on the build host. Native bridge and flags live in
`wasm/whisper/`; artifact/source hashes and compiler version are in
`public/whisper/build.json`. Licenses/notices are in `public/licenses/whisper/`.
Upstream [browser example](https://github.com/ggml-org/whisper.cpp/tree/v1.9.6/examples/whisper.wasm)
informed the wrapper, but the app uses its own bounded lifecycle/worker API.

```sh
npm test
npm run test:api
npm run test:release
# These explicit checks download about 230 MiB of weights to ignored artifacts/:
npm run fetch:whisper-models
npm run dev -- --port 5176
npm run test:browser:transcription
SPEECH_BENCHMARK=1 npm run test:browser:transcription
npm run test:browser:transcription-offline # production build; network server is shut down
```

The benchmark panel also accepts a local PCM/float WAV at 8–96 kHz, using the first
1/3/5/10/15/30 seconds (or the actual shorter file duration). Files are processed
locally by the preparation worker and enter the same queue. RTF is **inference
duration / actual chunk audio duration**, including VAD/Whisper processing but
excluding queue wait and initialization. It includes overlap audio when present.
Initialization timing covers native engine/context creation; download/cache
verification happen before that timing. Heap reports allocated WASM linear
memory, not live native bytes or total browser process memory.

Short clips are padded to at least 1.1 seconds, and the default Whisper encoder
context remains in use. Encoder overhead is significant; inference time is not
linear in speech duration. q5_1 reduces weights but not all compute buffers.
Even tiny can allocate hundreds of MiB. More inference threads may worsen overall
reception under CPU contention. Reduce threads/model size/receiver count, use
VAD and hide spectrum rendering if needed.

Measured results and the exact validation boundary are recorded below after
running the real-model browser check. Generated RF is not live hardware evidence.

## Troubleshooting and limits

- **No text:** wait for model-ready, verify the decoder produces voice, the
  receiver is included, squelch opens, and a transmission ends. Continuous audio
  yields a chunk at the configured maximum. Try a local speech WAV to isolate RF
  issues. A phone may not have sufficient memory/CPU even when ordinary audio works.
- **Model/cache failure:** retry online, free storage or delete/re-download a
  damaged model. An integrity mismatch is never bypassed. Small models can exceed
  practical browser memory; choose base.en-q5_1 or tiny.en-q5_1.
- **Noisy/invented text:** enable VAD, improve RF/squelch, reduce spurious
  receivers, and use useful vocabulary prompts. Speech recognition cannot
  reliably recover unintelligible or encrypted audio.
- **Queue drops:** infer less audio or use a smaller model. More simultaneous
  receivers share one context; their total activity can exceed real-time capacity.
- **Offline failure:** save the app assets and both chosen models first. Dev
  mode is not an offline app; production service-worker installation is required.

There is no speaker diarization, translation, semantic analysis, incident
correlation, remote provider, background OS service, or notification output.
Mobile browsers can suspend tabs/workers; uninterrupted background reception
cannot be guaranteed. Verify consequential information against source audio.

## Measured desktop results (2026-12-21)

Actual Chrome WASM on Ubuntu, AMD Ryzen AI 7 350 (8 cores / 16 threads), CPU
SIMD, no GPU/NPU. One sequential pass; ordinary desktop apps remained running.
The public-domain human JFK fixture is 11 seconds; 15/30-second inputs repeat
that recording explicitly. Values below are measured RTF, not estimates or a
phone benchmark. The first clip in each model/thread sequence includes cold
compute setup; later clips reuse the context.

| Model | Threads | 1 s | 3 s | 5 s | 10 s | 15 s | 30 s |
| --- | --- | --- | --- | --- | --- | --- | --- |
| tiny.en-q5_1 | 1 | 4.42 | 1.45 | 0.88 | 0.46 | 0.32 | 0.32 |
| tiny.en-q5_1 | 2 | 3.47 | 0.74 | 0.44 | 0.24 | 0.16 | 0.16 |
| base.en-q5_1 | 1 | 10.62 | 3.54 | 2.13 | 1.13 | 0.79 | 0.79 |
| base.en-q5_1 | 2 | 7.91 | 1.89 | 1.11 | 0.60 | 0.39 | 0.40 |

Independent full-fixture runs with VAD and two threads:

| Model | Inference | RTF | Allocated WASM heap | Native initialization |
| --- | --- | --- | --- | --- |
| tiny.en-q5_1 | 3.45 s | 0.31 | 636.9 MiB | 58.2 ms |
| base.en-q5_1 | 5.77 s | 0.52 | 725.6 MiB | 74.2 ms |
| base.en | 7.16 s | 0.65 | 882.7 MiB | 110.3 ms |

These results do not establish multi-receiver real-time capacity, phone
performance, or transcription accuracy on actual P25 Trunking radio speech. Small
models are offered for quality/latency experiments; this timing comparison
focuses on tiny/base because those are practical starting points for radio.
Full machine-readable results are written to ignored
`artifacts/transcription/browser-results.json`; benchmark runs include
`benchmarks` entries for each model/thread/duration.

All six offered Whisper variants have also completed actual speech inference:
tiny.en and tiny.en-q5_1, base.en and base.en-q5_1, small.en and small.en-q5_1.
The small-model checks took roughly 24 seconds (q5_1) and 29 seconds (float)
for 11 seconds of speech, allocating about 1,046 and 1,613 MiB of WASM heap.
They work in this browser but are slower than real time on this fixture.
For optional reproduction, first explicitly fetch extra models with
`node scripts/fetch-whisper-models.mjs tiny.en small.en-q5_1 small.en`, then
set `SPEECH_MODELS=tiny.en-q5_1,tiny.en,base.en-q5_1,base.en,small.en-q5_1,small.en`
when running `test:browser:transcription`.

The generated NFM speech test observed **zero AudioWorklet underruns during
inference**, with 19.6 spectrum frames/second during inference
and 20.5 while idle in the final six-model run. It checks the playback output as well as the pre-mute
tap, and exercises SAME and speech together on the shared raw NFM tap. A separate
production test shuts down its static/model server, reloads the installed app,
initializes cold inference workers, recognizes the speech fixture, then reloads
and deletes text history offline, with zero additional server requests.

Automated checks additionally cover real single-thread inference without
isolation, cached model reuse and corruption rejection, cancellation and model
switching, silent/static rejection, weak/noisy speech, filtering/exports, scroll
override and 390/768/1440 px layouts. Existing regression gates pass; OSM tile
images render under credentialless COEP, and the generated SpyServer fixture
still tunes, produces audio, and works on mobile layouts through the Go relay.
No live receiver or phone has been used to validate this transcription feature.
