# Spectrum

A browser-based SDR spectrum analyzer with a WebUSB receiver and WebAssembly ADS-B / Mode S aircraft tracking, WFM stereo, NFM, AM, optional EAS/SAME audio, OOK/ASK, rtl_433, WWV time-code, NXDN48 digital voice, DMR voice, Capacity Plus trunk following, packet data and fleet tracking, P25 Trunking Phase I/II, Meteor-M LRPT, and GOES HRIT / EMWIN decoders. React, TypeScript, and Vite; decoding runs locally. Receive IQ from WebUSB, the local SoapySDR bridge or a network SpyServer. RadioReference alias lookup and TLE refresh are optional network services.

```sh
npm ci
npm run dev
```

Open **http://localhost:5176** in Chrome or Edge on the computer with your RTL-SDR. Development uses port 5176; the installable production app uses port 5177. Both servers bind to loopback and avoid the reference apps. Generated WASM is included; normal frontend development requires Node/npm, not Rust; optional alias lookup also uses Go 1.26+. The verification scripts import TypeScript fixtures directly and need Node 22.18+ (Node 26 is used here).

## SpyServer network receivers

Select **Receiver → Radio source → SpyServer · network**, enter an `sdr://hostname:port` address (default port 5555), then **Connect SpyServer**. IQ travels through Spectrum’s Go server over a same-origin WebSocket; no local driver or WebUSB support is required for this source. The radio, relay and browser must be online. Existing WASM decoders and IQ recording use the resulting CU8 capture.

**Network IQ bandwidth** defaults to **Automatic · selected decoder**. It requests the smallest server decimation that covers the decoder’s frequency offset, bandwidth and minimum native sample rate. Manual bandwidths are available; stop and reconnect to change them. The server may offer a smaller usable RF bandwidth than its sample rate, and those limits are displayed and checked. Narrower slices are band-limited and resampled to the app’s selected capture rate without adding RF bandwidth. A decoder that needs more native samples is rejected. Wideband capture rates above 2.4 MSPS require enough native bandwidth; they are never created by upsampling.

SpyServer advertises hardware gain **indexes**, not dB, so the RF controls and SigMF metadata use index units. Shared receivers can lock device gain and constrain tuning to a fixed slice; local PPM and automatic hardware gain are unavailable. Tuning limits and control permissions update live when the server changes them. A disconnected server’s previous slice does not restrict the frequency you can prepare for the next connection; its current limits are checked when reconnecting. Retuning stops the stream, drains it through protocol acknowledgements, then starts a new IQ generation after settling. Sequence gaps, remote frequency changes, stalled connections and queue overflow stop reception instead of silently discarding IQ.

The Go relay uses the existing `/api` route at `/api/spyserver`; Vite development and preview proxy WebSockets to the API. No Kubernetes routing changes are needed. Public SpyServer targets are accepted by default; private, loopback, link-local and reserved destinations are blocked. To use a LAN receiver or restrict the relay to particular servers, set `SPYSERVER_ALLOWED_TARGETS` to comma-separated `host:port` entries in the server environment (also supported by Docker Compose). An explicit allowlist permits only its entries, including private addresses. DNS results are validated and the connection uses the validated IP. Connections, command sizes, message sizes and buffering are bounded. Radio samples now traverse the hosted server **for SpyServer**; direct USB and the optional SoapySDR bridge retain their existing paths.

`npm run test:api` includes simulated SpyServer negotiation, restricted control, retuning, continuity, destination policy and streaming resampler tests. `npm run test:browser:spyserver` starts a generated NFM SpyServer and the real Go relay, checks the 1 kHz tone through actual WASM/audio playback, retuning, gain indexes, SigMF provenance and mobile layout. An optional short live check is `cd backend && SPYSERVER_LIVE_TARGET=sdr://host:port go test -run TestSpyServerLive -v`. The supplied server at `209.99.148.102:5556` was reachable on December 1, 2026: a 300 kSPS slice worked, while a full 2.4 MSPS stream showed remote sequence gaps. A later attempt closed during the handshake, so availability was intermittent. This does not establish reception quality for a particular station.

## Radio sources

Select the radio in **Receiver → Radio source**. RTL-SDR and HackRF One/Pro connect directly through WebUSB. The optional local SoapySDR bridge adds Airspy R2/Mini/HF+, SDRplay RSP, LimeSDR, bladeRF, USRP, PlutoSDR and other installed receive drivers. Device capabilities govern tuning, gain and decoder compatibility. See the [bridge and hardware guide](bridge/README.md) for installation, TLS, driver requirements and validation limits.

Capture rates up to **20 MSPS** are available on compatible sources. Spectrum display, full-rate IQ recording and spectrum replay use the selected sample rate; existing fixed-rate decoders retain their compatibility limits. A future ATSC decoder can receive the wideband stream. The SoapySDR bridge offers CU8 (default), CS16 little-endian or CF32 little-endian output after any required rate conversion. CF32 retains the driver's float32 precision without integer quantization; CS16 preserves more resolution than CU8. Spectrum, GPS, AIS and Meteor accept higher-resolution input; other decoders require CU8. Recorded bytes, file extensions, SigMF datatypes/counts and size estimates follow the negotiated format. Native rate/format are displayed and retained in metadata. HackRF's direct WebUSB path still uses its ordinary 8-bit mode.

## GPU acceleration

Use **Processing → DSP acceleration** to choose **Automatic**, **CPU only** or
**Prefer GPU**. Automatic benchmarks workloads separately. Expand **Recent
acceleration checks** to see which ones used WebGPU. Every decoder benefits
from the shared display path. Selected DSP workloads and local speech can also
run on the GPU. [Workload coverage, fallback and tests](docs/acceleration.md)

## Find Frequency

**Find Frequency** at the bottom of the workspace guides a live receiver through an idle background sweep, discovery while you trigger your device, and irregular trigger/idle confirmation trials. Choose one or more ranges (or **Use current view**) within the connected receiver’s tuning limits. Gain is fixed throughout the search; auto gain and your original tuning/decoder/monitor settings are restored on cancel. Searching pauses decoding and cannot run during IQ recording or replay. **Use frequency** finishes the search in spectrum-only mode, where you can select any compatible decoder or record IQ normally.

Measurements run in the existing capture worker only during requested dwells. Consecutive 2,048-sample Hann FFTs retain peak power as well as mean linear power and brief-peak occupancy. Two baseline passes and three discovery passes use overlapping windows, discarding the outer 12% on each side and the central ±1.5% of the usable native band. Window starts/directions change across passes. A shared absolute-frequency grid groups adjacent bins and merges overlapping-window detections. Previously active frequencies can qualify when their activity changes. Wide searches automatically use coarser aggregation cells to keep retained statistics bounded (approximately 200,000 cells), while retaining native short-FFT peaks and their actual frequencies. The UI reports this grouping; narrow the ranges for finer bandwidth estimates and faster searches.

The strongest eight candidates are tested with five trigger/idle pairs each. Prompts appear after retune settling; trigger windows include reaction time and quick presses, while idle windows exclude a 1.2-second grace period. Only actual observed samples count. A candidate follows prompts when it appears in at least four of five trigger windows and at most one of five idle windows, with matching absolute frequency at two tuner offsets. Counts, skipped/incomplete trials, estimated threshold bandwidth, and clipping warnings remain visible. Multiple correlated signals can be reported; this is evidence of activity correlation, not device identification, modulation detection, or decoding. No result can prove that a silent or very brief transmitter was absent.

Retunes use the normal drained-read/revision pipeline plus 120 ms of discarded post-tune samples. Partial FFTs never cross a retune. Cancel aborts pending measurement, waits for any in-flight tune, and restores the saved receiver settings. Disconnects stop the search and preserve the original settings for reconnection. Search tuning is not persisted over the normal saved configuration.

`npm test` covers intermittent and persistent signals, changed baseline activity, multiple correlated candidates, inconclusive searches, overlapping/DC/edge coverage, retune/reaction exclusions, cancellation, stale revisions, and restoration. With the development server running, `npm run test:browser:find-frequency` sends generated intermittent IQ through a simulated HackRF USB interface and the actual capture worker. It checks discovery, confirmation at offset tuner positions, duplicate ranges, normal tuning/capture handoff, cancellation, and mobile layout; no physical radio is accessed.

## Workspace and phone layout

On desktop the left sidebar groups **Receiver** (including center frequency), **Decode as…** (channel and filter), **RF settings**, **Processing** and **Recording**. It scrolls independently so tuning stays within reach while you inspect a long list of messages. The page, notebook and library share the sidebar’s thin scrollbar style. When opening notes or the library for the first time, the header button shows a spinner while the module loads. Use **Display span** in the spectrum header to zoom and **Audio output** below the plot for playback, volume and WFM stereo mode.

The workspace shows tools for the current decoder. **EAS / SAME** is available for AM, NFM and WFM. **Multiplex spectrum** and **RDS / RBDS** appear for WFM. These three panels start collapsed. **Audio output** stays open for decoders with audio. **Local transcription** appears for AM, WFM, NFM, WWV, NXDN48 and P25, and stays accessible while enabled or busy. **Find Frequency** is below the other tools.

At 581–960 px, **Receiver** and **Decode as…** sit side by side above the plots. At 580 px and below, **Receiver** comes first, followed by the spectrum and decoder controls. Expanders share a left-aligned chevron that points right when closed and down when open. Form values, reception, playback, recording and decoder history survive folding and resizing. Folding the spectrum or multiplex view pauses its FFT work. The saved RF display preference stays unchanged.

## Install and use offline

```sh
npm run app
```

Open **http://localhost:5177** in Chrome or Edge. The development page at port 5176 also has an **Install app** entry that opens this version in a new tab while keeping the current radio session open. Choose **Install app** in the installable version’s header, wait for **Offline ready**, then choose **Install Spectrum**. The browser also offers installation from its address bar/menu when eligible. Installed Spectrum opens in its own window. On the first visit, leave the page open until offline setup finishes; installation alone does not guarantee all files have been saved.

`vite-plugin-pwa` generates the install manifest and injects the offline inventory; Workbox handles revisioned precaching and incremental updates. The production build caches the complete app, nested worker chunks, all eleven WASM binaries (shared core plus decoders), the audio worklet, fonts, icons and license/source files—about **5.3 MB uncompressed**. These are disk-cache downloads; only the selected decoder and its dependencies are instantiated in memory. After **Offline ready**, the app can reopen and receive/decode/play audio/record IQ with the network disconnected and the local server stopped. WebUSB still needs Chrome or Edge and your normal receiver permission. RadioReference lookup needs a running API server and internet access; saved aliases, manual aliases and XML import/export work offline. Clearing site data or browser storage eviction removes offline files; reopen online to prepare them again.

Updates download in the background and wait. **Install app / App → Update and reload** is available only after reception stops and recording has finished saving. Other open Spectrum windows must also be closed before applying an update, so another receiver session is not interrupted. Workbox removes obsolete asset revisions only when the new worker activates. A failed/incomplete download never reports **Offline ready** and can be retried from the app menu. The cache excludes API calls, credentials and recorded IQ. Only small app-specific worker messages remain for complete-cache verification, repair, and the multi-window update guard.

The development server remains at **5176** and does not register a service worker; preview defaults to **5177** to keep offline production caches away from HMR. To rebuild and serve an update, rerun `npm run app`; an already built app can be served with `npm run preview`. Both servers bind to loopback. Browser settings and USB permissions belong to the exact origin: `localhost` and `127.0.0.1`, or different ports, have separate storage. To retain existing development-origin preferences when installing, stop the development server and run `npm run preview -- --port 5176`, opening it with the same hostname you used before. Return to the dedicated development origin for HMR, or unregister the production service worker in browser developer tools before reusing that origin for development.

For HTTPS hosting, serve the contents of `dist/` at the origin root. Use revalidation/no-cache headers for `sw.js` and `index.html`; hashed assets may be cached immutably. Static hosting supports all local radio features; the optional `/api/tle` and `/api/p25/aliases` endpoints are provided by the Go server. The plugin uses `injectManifest` and `registerType: "prompt"`; its [offline precache configuration](https://vite-pwa-org.netlify.app/guide/service-worker-precache) explicitly includes WASM, nested workers, fonts and public license/source files. Manifest/installation requirements are described by [Chrome's installation guide](https://web.dev/articles/install-criteria), and updates follow the [service worker lifecycle](https://web.dev/articles/service-worker-lifecycle).

`npm run test:browser:pwa` starts its own temporary production server and a disposable, non-incognito Chrome profile. It checks Chrome installability, all decoder files, server-stopped/offline cold starts for every decoder, real AudioWorklet playback, offline IQ recording, browser restart without a server, mobile/desktop layouts, API cache exclusion, deferred updates, multiple-window protection, and retry after a failed decoder download. It never installs into your personal browser profile or accesses USB hardware.

## EAS / SAME emergency alert audio

Enable **Decode EAS/SAME** in the EAS / SAME panel while AM, NFM or WFM is selected.
One optional, separately loaded WASM audio decoder handles NOAA Weather Radio
and commercial EAS broadcasts, including raw headers, repeated-header recovery,
EOM markers, geographic/event filtering and independently observed NOAA/EAS
attention tones. Normal audio, stereo, RDS and squelch behavior are preserved;
NFM data is tapped before muting. Historical CU8 IQ replay and bounded PCM WAV
analysis are available in the same panel.

For the reception example near Mora, Minnesota: **162.425 MHz, NFM, 25 kHz width,
±5 kHz deviation**; Kanabec County SAME code **027065**. SAME is transmitted during
applicable alerts/tests rather than continuously. Single headers, repeated
agreement and recovered messages have distinct labels. Expiration uses issue
time plus purge; the year is explicitly inferred from the capture reference.
SAME has no checksum or authentication.

This is an **experimental receiver, not a substitute for a dedicated emergency
alert radio**. No automatic notifications or unmuting are performed. See
[the SAME guide](docs/same.md) for protocol details, offline county aliases,
filtering, file/replay instructions, validation commands and limitations.

## Docker and GHCR

The production Kubernetes deployment at **https://spectrumsdr.com** uses the
existing Traefik Gateway and cert-manager Spaceship DNS challenge. See
[GitOps ownership and deployment status](docs/GITOPS.md). Kubernetes manifests
and shared Gateway configuration belong in the private
`neoscrib/homelab-gitops` repository; this source repo keeps Docker Compose for
local use. The Flux ownership handoff is approved; its verification is recorded
in the GitOps deployment runbook.

```sh
# Set RR_APP_KEY in .env.local (see .env.example), then:
docker compose --env-file .env.local up --build
```

Open **http://localhost:8080**. Compose runs one Go process serving the built frontend and the RadioReference/TLE API on the same origin. The image uses a non-root user and a read-only root filesystem; port 8081 in the container maps to localhost:8080. The application key is injected into Go at runtime, not baked into the image or the browser bundle. Each user supplies their own RadioReference Premium login when requesting aliases. Without a key, radio reception and saved/manual aliases still work; lookup stays unconfigured. Omit `--env-file .env.local` to start without a key file.

The checked-in WASM artifacts are used directly; Rust and Emscripten are not needed for image builds. The RTL-SDR connects to the computer running the browser through WebUSB. Put the Go server behind HTTPS for remote access. Its standard-library file server revalidates HTML and the service worker, caches hashed assets for a year, sets WASM/manifest MIME types, supports range requests, and returns 404 for missing assets. API responses stay out of the cache; `/healthz` reports process health without depending on an upstream service. Previously prepared offline apps can reopen even when the server is unavailable.

For local development, start `RR_APP_KEY=your-key npm run api` in another terminal. The Go service listens on `127.0.0.1:8081` by default (`LISTEN_ADDR` overrides it); Vite development and preview proxy `/api` there. The Go API uses only the standard library. `GET /api/p25/aliases` reports whether lookup is configured. `POST /api/p25/aliases` accepts a positive integer RadioReference database `system` ID, `username` and `password`. The server sends the request to the fixed RadioReference HTTPS SOAP endpoint. The legacy `/api/armer/aliases` route is reserved for older Minnesota ARMER clients. Requests time out, bodies are bounded, credentials are never logged or cached, and errors do not echo upstream payloads. Saved aliases remain available offline. `GET /api/tle?id=…` additionally uses CelesTrak with a SatNOGS DB fallback for the four Meteor catalog IDs, with bounded responses, catalog/checksum/epoch validation, a two-hour in-memory cache and a 15-minute provider cooldown after failures; this does not need an RR key.

RadioReference's SOAP endpoint currently returns no CORS permission headers for the browser's XML/SOAP preflight (checked November 23, 2026), so these calls use the same-origin Go proxy. There is one SOAP implementation; the former Node/Vite middleware has been removed.

`.github/workflows/publish.yml` builds **one image**, `ghcr.io/neoscrib/spectrum-analyzer`, for pushes and manual runs on **master**, using the built-in `GITHUB_TOKEN` with `packages: write`. Node builds the frontend, Go builds the server, and the final scratch image contains the binary, CA certificates, and `dist/` files. nginx and the separate API image are no longer built.

The image receives `latest` and full commit-SHA tags. A successful publish on `master` automatically dispatches the private GitOps worker with the exact published SHA tag; the worker updates the mapped image and Flux rolls it out from Git. Automated updates select the unique tag and clear the previous digest; optional verified digests remain available for manual promotions. See [credential setup, verification and rollback](docs/GITOPS.md). For a local Compose deployment, use `docker compose --env-file .env.local pull` followed by `docker compose --env-file .env.local up -d --no-build`. Authenticate with `docker login ghcr.io` first if the package is private.

For a production build without Docker, run `npm run build`, then `STATIC_DIR=../dist LISTEN_ADDR=127.0.0.1:8081 go run .` from `backend/`. Leave `STATIC_DIR` unset for API-only development with Vite. A configured static directory must contain `index.html` or startup fails. `npm run test:browser:server` tests the built server (default `http://127.0.0.1:18096`, override `APP_URL`), including workers, WASM, audio, service-worker caching, and offline reload.

## Receive and decode

1. Close other applications using the dongle. Click **Connect RTL-SDR** and select the receiver in Chrome's USB chooser. Supported WebUSB IDs are Realtek `0bda:2832` and `0bda:2838`, with R820T/R828D-family tuners.
2. Enter a **center frequency** in MHz and press **Tune**. This changes the hardware frequency. Retuning preserves the decoder's offset for WFM/AM/NFM/OOK/WWV. P25 Trunking keeps its absolute control frequency fixed while you reposition the capture.
3. Set **display span** from 25 kHz to 2.4 MHz. This crops the spectrum around the center; the hardware continues capturing at **2.4 MSPS**. Zooming does not change decoder tuning or its channel filter. Spans wider than the captured band are intentionally unavailable; there is no sweep mode.
4. Select **Decode as… → WFM**, then click a station on the spectrum or enter its **decoder frequency** and press **Set**. The decoder independently mixes and filters that channel from the captured IQ. Its entire channel must fit inside the capture. Keyboard users can focus the spectrum and use left/right arrows (10 kHz; Shift for 100 kHz).
5. Click **Play audio**. WFM outputs **stereo, 48 kHz PCM**, with a 15 kHz audio low-pass per channel and selectable 75 µs, 50 µs, or no de-emphasis. **Auto stereo** recovers the broadcast’s 19 kHz pilot and 38 kHz difference channel. The output indicator reports **Stereo · pilot locked** after acquisition. Without a stable pilot it smoothly falls back to mono; choose **Mono** to force mono output on noisy stations. The WFM RDS/RBDS panel decodes broadcast station information by default.

**Channel width** is the digital WFM filter width, independently selectable from 150–220 kHz. **Tuner gain** and **frequency correction** apply with the RF settings button while connected. Connecting uses the currently displayed RF draft values. The RF panel explicitly shows the applied/saved values and flags pending changes, so a slider draft cannot be mistaken for a hardware setting. The driver rounds manual gain to a supported hardware step. Bias tee stays off. Stop releases the USB interface; reconnect reuses the selected receiver. After a disconnect/error, the next connection opens the chooser again.

Use **Try FM test signal** to run generated CU8 IQ through the exact same FFT, WASM decoder, and AudioWorklet. The source is clearly labeled, resets tuning to 100.0000 MHz / 100.1000 MHz, and produces a stereo multiplex with **1 kHz on the left, 2 kHz on the right**, a 19 kHz pilot, and two neighboring test carriers. It never accesses the receiver. Gain and PPM have no effect on this generated source.

With WFM selected, expand **Multiplex spectrum** just above **RDS / RBDS**
to see a one-sided **0–65 kHz** plot. It observes the real FM discriminator output at
**240 kSPS**, before pilot recovery, stereo decoding, the 15 kHz audio filters,
de-emphasis, and conversion to 48 kHz PCM. Its 120 kHz Nyquist limit covers the
whole display. Bin positions use the tap's actual sample rate and FFT length:
4,096-point Hann FFTs give **58.6 Hz/bin** at the current rate. Closing this
view stops the tap, FFT and plot updates.

**Refresh** sets the multiplex target from **5 to 30 fps** (default **10**).
Each update covers whole FFT windows, so 30 fps gives about 29.3 updates per
second of signal. **Decay** sets the time constant for averaging linear bin
power before conversion to dB. Choose **0.1–2 s** (default **0.6 s**). Try
30 fps with 0.6 s decay for smoother motion, or 0.2 s to follow changes in
the audio more closely. Changing the refresh rate preserves the decay time.

With **DSP acceleration** set to **Automatic**, expand **Receiver → Recent
acceleration checks** after a few seconds of reception. **WFM multiplex FFT**
and **WFM multiplex plot** are timed separately, so the app can use the CPU
for one and WebGPU for the other. The main spectrum has its own checks.

References identify **L+R at 0–15 kHz**, the **19 kHz pilot**, **L−R at 23–53 kHz
centered on 38 kHz**, and **RDS/RBDS at 57 kHz**. The last is a frequency
reference, not a presence detector; the separate RDS/RBDS panel confirms reception from CRC-valid data.
**Vertical zoom** and **Top** change only the displayed dB range, independently
of tuner gain. Levels are relative to a full-deviation (75 kHz) tone, not RF
dBm. The plot remains available in auto stereo and forced mono. View toggles
and mono/stereo changes preserve decoder state, the sample clock, and queued
audio. The FM test signal now includes actual encoded test RDS around **57 kHz**,
with the synthetic station name **SPECTRUM** and a fixed RadioText message.

The spectrum is an 8,192-point Hann-windowed FFT (293 Hz/bin at 2.4 MSPS). Display zoom does not increase FFT resolution. Trace smoothing, peak hold, display floor, waterfall, and PNG export are available. **Freeze view** leaves acquisition and audio running. Power is relative **dBFS**, not calibrated dBm or SNR. Input power includes the full captured band; ADC clipping counts samples at the converter limits. DSP processing is time spent processing one block divided by that block's RF duration, not total machine CPU usage.

**Refresh** below the main spectrum sets a common target for the trace and
waterfall. Each new RF spectrum adds one waterfall row. **Default** waits at
least 30 ms between transforms. Explicit targets range from **5 to 60 fps**.
The receiver block rate and browser can limit the actual rate. For example,
65,536 samples per block at 2.4 MSPS allow about 37 updates per second.
Both refresh settings and multiplex decay are saved in this browser.

Uncheck **Show spectrum & waterfall** in **Processing** to keep both plots hidden across sessions. Reopen the spectrum panel to turn them back on. The display preference persists locally. While hidden, the main RF FFT and canvas rendering stop; tuning, decoder panels, audio, and IQ recording keep running. Showing the plots again starts a fresh live display. The WFM multiplex spectrum has its own independent visibility control.

The shared analog DSP folds symmetric FIR taps, uses fixed-size chunks and independent accumulators, and processes I/Q together to share coefficient loads and ring bookkeeping. Mixer/decimation counters avoid high-rate integer division. NFM squelch compares linear power with the existing 3 dB hysteresis; dB conversion remains in telemetry. CTCSS evaluates its tolerance candidates together on one unwrapped sample window. These optimizations use portable scalar WASM and do not require SIMD support.

WFM channel filtering runs in two stages: **2.4 MSPS → 480 kSPS → 240 kSPS**. A broad 71-tap anti-alias filter precedes the 81-tap channel filter, which preserves the previous 401-tap filter's cutoff and transition width. RDS similarly filters at **240 → 48 → 24 kSPS**. Pilot lock compares power directly, calculating its displayed amplitude once per block. Fully mono output skips the unused difference-channel convolution while retaining its filter history for stereo acquisition. RDS display updates are batched with signal-monitor updates to avoid extra app renders. Desktop before/after benchmarks measured approximately **40% less WFM DSP time** than the previous optimized version, with stereo and RDS enabled; these figures do not measure a particular phone's CPU usage. Regression checks cover channel response, alias rejection, stereo separation, RDS, multiplex observation and arbitrary input chunk boundaries.

Generated test sources wait for DSP and can slow down. Live USB must sustain the full 2.4 MSPS input, so a successful demo alone does not establish live throughput. `npm run test:browser:live-dsp` uses the Vite development server, a virtual RTL-SDR provider delivering continuously paced CU8, the actual capture/read queue and decoder workers, and audible AudioWorklet output. It tests WFM, AM and NFM including WFM and open-squelch NFM static under Chrome CPU throttling (`CPU_THROTTLE`, default 4; `LIVE_DSP_SECONDS`, default 12). Use `LIVE_DSP_DECODERS=wfm LIVE_DSP_SECONDS=90 CPU_THROTTLE=4 npm run test:browser:live-dsp` for longer WFM-only tone and static checks. It never opens physical USB hardware and refuses to run if provider interception fails. This stress test is not an emulation or validation of a Pixel 5. The bounded live-input overload guard still stops reception instead of silently dropping samples.

Settings persist in browser-local storage. IQ/audio are processed locally and are
not uploaded. [IQ replay](docs/replay.md) shares file selection and controls across
Spectrum, GPS, AIS, GOES, ADS-B and the analog EAS/SAME panel. Metadata keeps its original
timestamp precision and source fields; each decoder retains explicit format/rate
limits. Spectrum replay accepts CU8, CS16 and CF32 through 20 MSPS.

## Operator's Notes

Open **Operator's Notes** from the header and choose **New note**. Give it a
title, write in Markdown, and switch between **Write** and **Preview**. Use
**Save note** or Ctrl/⌘+S to save. Closing the drawer keeps a draft until you
reload or close the app. Switching notes with unsaved changes asks before
discarding the draft. This prompt and the confirmations for deleting folders,
library files and schedules keep audio playing while you decide. Press Escape
or choose **Cancel** to go back. Your browser may still warn you if you reload
or close the tab with unsaved edits.

Use **New folder** next to **New note** to create a folder. A path such as
`Meteor-M/December` creates both levels. New notes start in the open folder.
Edit a note's **Folder** to move it, or clear the field to move it back to the
top level. The pencil beside a folder path moves or renames its whole subtree.
Only empty folders can be deleted. Search spans all folders, note titles,
text, default decoders and listed attachment names.

In a saved note or preview, click a frequency to tune and return to the
analyzer. The button shows which decoder it will use.

- `461.1500 MHz` uses the note's **Default decoder**, which starts at **Keep current decoder**.
- `162.425 MHz (NFM)` switches to NFM even in a note with DMR as its default.
- **Insert tuning** writes the current frequency and decoder at the cursor.

Include units (Hz, kHz, MHz or GHz). Code samples and existing Markdown links
stay untouched. Tuning respects receiver limits and is disabled during IQ
recording and replay. You can still read and edit notes.

### Attachments and inline images

In **Write**, use **Add files** to save any file type to the local library,
or **From library** to reuse a file or IQ recording. The link button inserts
Markdown at the cursor. The image button embeds a PNG, JPEG, WebP, GIF, BMP or
AVIF. Preview resolves the ID on this device. For example, the same file can
appear as a link and an image.

```md
[Raw channel](attachment:e26045f3-28c7-49db-a143-b5c945b55973)
![Channel 2](attachment:e26045f3-28c7-49db-a143-b5c945b55973)
```

These are example IDs. Use the editor buttons for the actual links. Remote
Markdown images stay blocked. Open an attachment to preview supported images
or audio, replay a recording or download the original file. Removing an item
from **Attachments** keeps any inline references. Canceling a draft or deleting
a note leaves its files in the library. Library deletion is blocked while a
saved note references the file.

In Meteor-M, **Save pass to notes** creates an editable draft under
`Meteor-M` with tuning, decoder counts and a snapshot of each available raw
channel image. Finish a library capture first to link it to the report.
Choose **Save note** after adding your observations.

### Backups

Saved notes work offline in this browser on this site. Clearing site data
removes notes and files. Choose **Export all** at the bottom of the notes list
(**All notes** on mobile). The default JSON includes all saved notes and folders,
even during a search, with decoder choices, edit times and file references.
Choose **Include linked files** to make a portable `.sdrnotes` backup containing
each referenced file once, including linked IQ and SigMF metadata. Check the
size before exporting. Unlinked files remain in this browser. Review recordings
and metadata for private details such as station coordinates before sharing.
**Import** accepts both formats, skips unchanged notes, and preserves conflicting
edits as copies marked **(imported)**.

Use **Download Markdown** on a single note to save its title and text,
including inline decoder tags. For the default decoder, use the JSON backup.

## RDS / RBDS station information

Expand **RDS / RBDS** to switch **Decode RDS/RBDS** on or off. It starts enabled for WFM. The panel shows the
transmitted **PI code**, eight-character **Program Service name**, **RadioText**,
and **program type**. Broadcast details are collapsed by default and contain
TP/TA, music/speech, the broadcast UTC clock and local offset, group counts, and
the last validated group. Choose **RBDS · North America** or **RDS · International**
for PTY labels; this is a saved display preference and does not retune the radio.
PI is displayed as transmitted, without guessing call letters from it.

The Rust WFM module feeds its real **240 kSPS discriminator output** directly to
an independent 57 kHz quadrature downconverter, narrow low-pass filter and
24 kSPS decimator. Parallel biphase timing hypotheses and complex differential
symbol decisions recover the 1187.5 bit/s stream without depending on stereo
pilot lock. The receiver accepts only complete A/B/C(or C′)/D groups with all
four (26,16) CRC/offset checks valid, including the repeated PI in version B.
Two unique valid groups with the same PI confirm reception. This first version
rejects damaged blocks rather than attempting error correction. A spectral peak
or pilot lock alone never reports RDS reception.

Implemented metadata groups: **0A/0B** (PS and traffic/music flags), **2A/2B**
(64/32-character RadioText with A/B message resets), and **4A** (clock/date).
PS segments must repeat consistently; RadioText is published after all segments
through its terminator, or its entire fixed-length buffer, have arrived.
The G0 repertoire includes accented characters. Other group types are counted;
AF, RT+, TMC, EON and RDS2 additional streams are not interpreted. The protocol
references are [NRSC-4-B](https://www.nrscstandards.org/standards-and-guidelines/documents/archive/nrsc-4-b-standard-2005.pdf)
and its [coding/character annexes](https://www.nrscstandards.org/standards-and-guidelines/documents/archive/nrsc-4-a-annexes-2005.pdf).

RDS reception works with the multiplex plot closed and with forced mono audio.
The optional spectrum still performs no FFT work while closed. Switching audio
mode, toggling the plot, and toggling RDS do not reset PCM or retune the receiver.
Disabling RDS releases its demodulator state and clears station information;
re-enabling reacquires it. After two seconds without a validated group, the
panel reports signal loss and labels retained fields as last decoded information.
The transmitted clock is displayed as data and does not change the system clock.

**Try FM test signal** transmits synthetic PI `1234`, PS **SPECTRUM**, RadioText
**Spectrum SDR - browser WASM RDS/RBDS demo**, PTY 10, and a fixed test CT timestamp.
It uses a separate JavaScript differential/biphase encoder and runs through the
same CU8 channelizer, WFM demodulator and Rust RDS receiver as live input.
Tests cover independent published CRC words, every single-bit group corruption,
C′ handling, text assembly/reset, noise/tone rejection, carrier phase/error,
clock drift, PCM equality with RDS enabled/disabled, and browser playback.
An independent [redsea MPX recording](https://github.com/windytan/redsea/blob/b16943e17f6b954c87a70a35307691fc1bf5b735/test/resources/mpx-testfile-yksi.flac)
also recovers its expected PI `6201` and PTY 14 through the actual WASM.
Live RDS reception with the attached receiver has not been tested for this change.

## Record audio or schedule a capture

Tune a channel and choose **Recording** below **RF settings**. Select a format, duration and destination, then press **Record audio** or **Record IQ**. You can stop early. A data-only decoder defaults to IQ.

| Format | Approximate storage per minute | Use |
| --- | ---: | --- |
| WAV · signed 16-bit PCM | 11.52 MB | Default for audio decoders. Uncompressed stereo at 48 kHz |
| Ogg Opus · 96 kbps | 0.73 MB | Smaller stereo files with the browser's [WebCodecs encoder](https://developer.mozilla.org/en-US/docs/Web/API/AudioEncoder). Available when supported |
| Raw IQ + SigMF | 288 MB at 2.4 MSPS CU8 | Full RF window for later analysis or decoding |

Audio comes directly from WFM, NFM, AM, WWV, P25, NXDN48 or DMR. Speaker volume and **Play audio** have no effect. The file preserves decoder squelch and quiet gaps. Simultaneous decoded P25, NXDN48 or DMR calls share one timeline before playback-only mute, solo, gain and pan. Scanning and automatic retuning pause on the selected RF window while recording.

**Library** is the default where available. Recordings stay in this browser's origin private file system (OPFS). Choose **Open library** to preview or download audio. **Create notebook entry** automatically links each completed file to a new note with its tuning, time and duration. Set **Notebook folder** to a path such as `Radio/Weather`, leave it blank for the notebook root, or uncheck the option to save the file alone. Missing folders are created. Export important files or back up notes with their attachments before clearing site data. For manual recordings, a local folder and a bounded in-memory download are also available.

### Scheduled recordings

1. Tune the receiver and select **Schedule recording**. Check **Saved tuning** and name the schedule. A test signal creates a test schedule. A live schedule needs a live receiver at the saved sample rate.
2. Enter a start time and duration in **Calendar**. Choose a one-time recording or **Repeat**, select weekdays for a weekly schedule, then choose **Never** or a number of runs. **ISO 8601** edits the same interval as text. Check upcoming times and estimated storage per run. Timed audio supports up to six hours and IQ up to one hour per run.
3. Save the schedule. Keep Spectrum open, the device awake and the source streaming. The recording panel can be collapsed and playback can be off. Each run saves to the library and restores the previous tuning. A manual retune ends the capture and keeps your new tuning. Use the schedule list to edit, pause, resume or delete. **Use current tuning** replaces the saved tuning when editing.

Schedules live in this browser's IndexedDB and survive reloads. A closed app cannot wake the device or connect a receiver. Browser suspension and [background timer throttling](https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout#timeouts_in_inactive_tabs) can delay or prevent starts. Check the last run in the schedule list. Missed starts are skipped. Conflicts with another recording, a busy receiver or an undismissed download skip the run. Clear downloaded captures before leaving a schedule unattended.

The editor supports a subset of [ISO 8601-2](https://www.iso.org/standard/70908.html) repeating intervals. The duration controls the length of each file and the F rule sets the time between starts.

| Example | Meaning |
| --- | --- |
| `2027-01-06T11:00:00/PT15M` | One 15-minute recording in local time |
| `R4/2027-01-06T11:00:00/PT15M/F1W` | Four weekly recordings of 15 minutes each |
| `R/2027-01-06T11:00:00Z/PT30S/F300S` | Record 30 seconds every five minutes indefinitely, anchored to UTC |
| `R/2027-01-04T11:00:00/PT2M/F1WL{1,3,5}KN` | Mondays, Wednesdays and Fridays for two minutes |

Use whole seconds, minutes or hours for duration. Cadences support seconds, hours, days, weeks, months and years. F1M means one month. Weekly selections include the start day. Monthly and yearly dates clamp to the last day of short months and return to the original day when possible. Local calendar rules follow the browser's time zone, including seasonal clock changes. Add Z or an explicit offset to keep a fixed UTC schedule.

Run `npm run test:browser:schedules` against a running development server for generated audio, calendar and ISO entry, retuning, persistence, notebook links and mobile layout checks.


## Record IQ

Start the receiver (or a generated test source), then choose **Raw IQ + SigMF** in the **Recording** panel. Choose a duration and press **Record IQ**. Recording saves the full selected capture before channel filtering, as headerless interleaved I, Q. RTL-SDR normally produces **2.4 MSPS CU8** (`.cu8`, zero near 127.5): **4.8 MB/s / 288 MB/min**. The SoapySDR bridge can instead provide signed 16-bit little-endian (`.cs16`) or float32 little-endian (`.cf32`); the panel shows the actual format, rate and data volume. Decoder audio, spectrum display zoom, and view freeze continue independently. Squelch does not gate recording; quiet and active portions are both retained.

- **Library · on this device** streams IQ into the browser's origin private file system (OPFS) and stores its SigMF metadata and decoder settings in IndexedDB. Wait for **Saved to library**. Open **Library** from the header to search, describe, replay or export recordings, view linked notes, add files and check estimated site space. **Request persistence** asks the browser to protect site data from automatic eviction. Available space can change during a capture. Export important files before clearing site data.
- **Folder · stream to disk** uses Chrome/Edge's [File System Access API](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access). Select a folder for the capture; samples stream to a new uniquely named file without holding the whole capture in RAM. Stop manually, choose an automatic RF duration, or record until stopped. IQ and metadata are finalized in that folder; wait for **Saved to chosen folder** before closing the tab. Browser folder access can be canceled without interrupting reception.
- **Download · up to 64 MiB** works without a folder picker. It retains one bounded capture in memory (about **14 seconds CU8**, **7 seconds CS16** or **3.5 seconds CF32** at 2.4 MSPS). After recording, download the IQ file and **Download SigMF metadata** separately. Download both before starting a new recording, discarding, reloading, or closing the tab. A requested duration longer than the memory limit ends at a complete-sample boundary.

The matching `.sigmf-meta` file follows [SigMF 1.2.6](https://sigmf.org/) with datatype `cu8`, `ci16_le` or `cf32_le`, actual sample rate, center frequency, host start timestamp, complex sample count, recorder, source provenance, and notes on requested gain/PPM and stop reason. Its `core:dataset` names the matching IQ file; keep the pair together. Other software must use that same format/rate and recorded center. Decoder channel width is recorded as context and has not been applied to the raw samples. Host timestamps are approximate receipt times, not calibrated receiver timestamps. File duration is calculated from the actual complex sample count.

Recording pauses bank scanning on the current RF window. Other windows are not captured. Applying receiver or decoder settings finishes the file before the endpoint/decoder resets; the next recording starts a new file. Stopping or losing the receiver also finalizes the recorded prefix. Storage writes use a bounded **16 MiB** queue; if storage falls behind, acquisition continues and recording ends at a contiguous prefix instead of skipping IQ and resuming. Write/close errors are reported without claiming a successful save. If IQ succeeds but its sidecar fails, download the retained metadata. The RTL-SDR has no sample timestamps here, so this does not verify hardware/USB continuity independently.

Generated recordings have **GENERATED** in their filenames and explicit test provenance in their metadata. The browser test records OOK/ASK IQ, downloads it, decodes that saved file through the real WASM decoder to recover `A6`, and verifies a direct-to-folder capture using actual Chromium file streams (with only the native folder chooser replaced by an origin-private test directory). It also checks byte/sample counts, metadata, cancel, retune/stop boundaries, display-only controls, audio playback during recording, holding a quiet scan window for the full recording duration, and responsive layouts. The generated sidecar was also validated against the official SigMF 1.2.6 JSON schema. Unit tests cover write order, queue/memory limits, disk/sidecar failures, stale capture IDs, policy changes, and RF metadata snapshots. User-supplied live sensor and Meteor recordings have subsequently been recovered. Automated recorder checks use generated input and do not prove hardware sample continuity. See [shared IQ replay and supported formats](docs/replay.md) and the [validation matrix](docs/validation.md) for the distinction between generated checks, recorded RF and live confirmation.

## rtl_433 device protocols

Select **Decode as… → rtl_433 · ISM devices**, tune your center near the desired band, and set **Decoder frequency** to the device's frequency (for example **433.920 MHz**). Selecting this decoder preserves your current tuning. Center **433.750 MHz** and decoder **433.920 MHz** keep a 433.92 MHz signal away from the hardware center/DC spike. Use a suitable antenna, gain, and decoder channel width; 200 kHz is the default. Display span remains independent.

This embeds the actual [rtl_433 25.12](https://github.com/merbanan/rtl_433/tree/25.12) C engine, compiled to WASM with **all 284 visible protocols**. Its **253 upstream default-enabled protocols** run initially. Select **All protocols** to include the 31 optional decoders, or **One protocol** to reduce ambiguity and processing. Names/numbers come from the compiled registry. All mode can produce more false positives, especially with protocols without checksums. OOK threshold is automatic by default; a manual threshold is relative to filtered IQ. OOK/FSK burst counts indicate detector activity, not CRC validation counts or supported-device counts.

The shared Rust IQ channelizer selects the decoder channel, filters it, and converts 2.4 MSPS CU8 to **240 kSPS signed 16-bit IQ**. The upstream engine retains pulse/demodulation state across input blocks and emits structured JSON with model, ID, protocol, and device-specific fields. This is a data decoder; it does not produce audio. The full registry is available, but protocols requiring a wider channel, another sample rate, or different RF hardware are not guaranteed to work in this pipeline. Frequencies other than 433 MHz are supported within the receiver's tuning range.

The message viewer keeps the latest **300 messages**, searches all decoded fields, and exports the full retained history as **JSONL**. Each line wraps the unchanged upstream `data` object with host receipt time, source (`live` or `test`), selected frequency/bandwidth, and engine version. Upstream `time` is relative to the current decoder session, not UTC; retuning/reconfiguring restarts that clock. RF levels are relative, not calibrated dBm. Encrypted protocols may expose headers and opaque encrypted fields; the decoder does not decrypt them.

Expand a message to see its **Raw hex** beside the decoded JSON. The hex is the actual demodulator input preserved before protocol-specific inversion, reflection, dewhitening or other transformations. One decoder invocation can include repeated or multiple packets; rows retain their source indexes and exact bit lengths. Identical rows are grouped visually, partial bytes use brackets, and **Show bits** distinguishes captured bits from padding. At most 50 rows / 8 KiB of raw bytes are retained per message; truncation is labeled. JSONL preserves the complete retained rows in a separate `raw` sidecar and leaves upstream `data` unchanged. Collapsed messages do not render the packet inspector.

Hover or keyboard-focus a marked field to highlight its source hex and bits; hovering a byte highlights the corresponding fields. Click to pin a selection (also works on touch screens); Escape or **Clear selection** clears it. Verified layouts cover **SimpliSafe Gen 3** (`id`, `msg_type`, little-endian `ctr`, `cmac`, opaque `encr`, and CRC bytes for `mic`) and Nexus temperature/humidity/sauna sensors. Mapping checks the decoded values against the source packet, including the Gen 3 CRC and non-byte-aligned sync positions. Other protocols retain raw dumps without guessed field highlighting. Receiver metadata, model labels and other fields without verified source locations stay unlinked. Field highlighting does not decrypt payloads or authenticate CMAC tags. Layouts can be added in `src/rtl433/packet.ts` using source bit spans.

**Try rtl_433 test signal** generates two local RF fixtures at 433.920 MHz every three seconds: a Nexus-TH OOK temperature/humidity message (ID 66, 21.5 °C, 56%) and a fabricated SimpliSafe-Gen3 FSK frame with a valid wire CRC. Its opaque payload/tag bytes are fixtures, not actual encrypted/authenticated messages. Both pass through the real worker/channelizer/rtl_433 engine; generated messages remain marked as test data in history and export. No RF is transmitted.

`npm run test:rtl433` verifies both modulation families, positive/negative tuning offsets, three channel widths, arbitrary block sizes, manual/automatic threshold, protocol selection, and reuse of native state. `npm run test:browser:rtl433` checks the actual worker, raw dumps, linked field/byte hover and focus, partial bits, protocol changes, exports, decoder switching, and expanded packet layouts on desktop/mobile. An optional `RTL433_CAPTURE=/path/to/the/controlled-before.cu8 npm run test:rtl433` regression verifies the user's 12 known CRC-valid Gen3 frames without bundling private IQ. Live SimpliSafe-Gen3 reception was confirmed by the user: the browser decoded CRC-valid FSK frames with sensor ID, counter, CMAC, and opaque encrypted payload. The payload remains encrypted and the CMAC is not verified.

The generated JS/WASM are included. To rebuild them, install **Emscripten 7.0.0**, CMake 3.x and Python 3, activate emsdk, then run **`npm run build:rtl433`**. The build verifies and extracts the bundled upstream source archive into ignored `artifacts/rtl433-build`, adjusts only its scratch-buffer capacity for bounded calls, and builds without SDR hardware/network dependencies. `wasm/rtl433/bridge.c` embeds the upstream streaming callback. Keep `src/wasm-rtl433/rtl433.js` and `.wasm` together. The complete upstream source, GPL-2.0-or-later license, adapter source, build script and notices are served in **`public/licenses/rtl_433-*`**; preserve them when distributing covered builds.

## AM audio

Select **Decode as… → AM · amplitude modulation**, tune the desired channel, and click **Play audio**. Selecting AM preserves your hardware center and decoder frequency. Channel widths are **6, 8, 10, 12, or 16 kHz** (10 kHz default), independent of the display span and 2.4 MSPS capture. Output is 48 kHz mono, duplicated to both speakers. The AM envelope detector normalizes slowly against the carrier to compensate for RF level changes. Playback adds a 20 Hz DC blocker and a short muted startup; WWV time-code processing receives the original normalized AM before that playback filter. FM stereo and de-emphasis controls do not apply to AM.

The current tuner path remains 24–1766 MHz; selecting AM does not add lower-frequency reception. **Try AM test signal** generates a 1 kHz AM station at **120.100 MHz**, with a neighboring 3 kHz AM station at **120.140 MHz**, captured around 120.000 MHz. This is explicitly labeled synthetic data and uses the actual WASM and AudioWorklet. Select the neighboring carrier to hear its different tone.

`dsp_core_bg.wasm` supplies the shared high-rate channelizer; `wasm/src/am.rs` supplies the common AM envelope detector source. Standalone `AmDecoder` emits only audio; `WwvDecoder` uses the identical demodulator and additionally feeds its 100 Hz protocol decoder. Rust tests verify both tuning-offset signs, adjacent-channel rejection, channel-width filtering, mono output, and arbitrary IQ chunk boundaries. Browser tests measure rendered audio, select the neighboring station, retune across the center, and check volume/pause/stop and responsive layout.

## NFM, frequency presets, and scanning

Use **Frequency banks → FRS / GMRS → Channel 1 → Tune**, then **Connect RTL-SDR** and **Play audio**. Channel names are also clickable, including on narrow screens. Or choose **Decode as… → NFM** and enter any supported frequency directly. **Channel width** is configurable at 10/12.5/15/20/25 kHz; **FM deviation** independently selects ±2.5/5/7.5 kHz for audio scaling. Shared FRS/GMRS presets start at 12.5 kHz and ±2.5 kHz. Widen the filter/deviation when needed for a wider analog FM transmission. Output is mono, duplicated to both speakers at 48 kHz, with a fourth-order 300 Hz high-pass, 3.2 kHz low-pass, and 750 µs de-emphasis.

**Squelch** combines a configurable relative channel-power threshold with an out-of-voice-band FM noise detector, 3 dB level hysteresis, a 20 ms opening qualification, and approximately 250 ms hang time. The default threshold is −65 dBFS. It is not calibrated dBm; adjust for your receiver's noise level/gain. **Off** opens the audio monitor, including noise. Code detection receives the un-deemphasized discriminator before voice filtering. Proper anti-alias filters at 24 kHz → 4.8 kHz → 1.2 kHz prevent voice tones aliasing into signalling frequencies.

**Code filter → Any code** detects signalling without restricting playback. An optional CTCSS/DCS filter unmutes only a confirmed match. The implementation recognizes 50 common CTCSS frequencies and the 83 DCS codes in [ETSI TS 103 236](https://www.etsi.org/deliver/etsi_ts/103200_103299/103236/01.01.01_60/ts_103236v010101p.pdf), in both polarities. DCS uses repeated 23-bit Golay words at 134.4 bit/s; detection requires four successive matching words, allowing at most one differing bit per word. Some code/polarity pairs represent the same cyclic waveform, so equivalents appear together (for example **023N / 047I**). This does not infer a radio manufacturer's proprietary “privacy code” numbering. Codes are not encryption. Allow roughly 1–2 seconds for stable detection; very brief or weak calls may produce audio without an identified code.

The reusable preset library includes:

- **22 FRS/GMRS shared channels**, using the exact frequencies in [47 CFR 95.563](https://www.ecfr.gov/current/title-47/chapter-I/subchapter-D/part-95/subpart-B/section-95.563).
- **Seven NOAA weather frequencies**, named by frequency to avoid inconsistent WX numbering; see the [National Weather Service](https://www.weather.gov/abr/nwr).
- **US amateur FM calling frequencies** from the [ARRL band plan](https://www.arrl.org/band-plan).
- **A US marine simplex voice subset**, with the [US Coast Guard channel reference](https://navcen.uscg.gov/us-vhf-channel-information). This is not a complete marine/digital/repeater allocation table.
- **My frequencies** and user-created banks. Save/edit names, exact frequencies, AM/NFM/WFM modulation, filter width, and NFM deviation/squelch/code filters. AM/WFM presets tune individually; parallel bank monitoring currently supports NFM.

Click **Monitor / scan bank** to connect if needed or reuse the current source. All enabled NFM presets in the current 2.4 MHz capture run as independent WASM virtual receivers, up to **16 at once**. Only one active receiver is routed to playback, keeping the selected call until it closes. FRS/GMRS groups into **15 receivers around 462 MHz and seven around 467 MHz**. The tuner alternates windows after at least 0.75 seconds of quiet stream time, rather than retuning for each channel. Carrier activity holds the RF window, even while waiting for a code match. **Hold channel** pins the selected receiver/window after a call ends; **Resume scan** returns to automatic selection. **Next window** deliberately skips the current observation. Other RF windows cannot be monitored simultaneously with this one dongle. Display zoom does not change any virtual receiver, and gain/PPM changes retain the active bank configuration.

Banks and per-preset settings persist locally. Export/import the versioned JSON library to back them up; imports replace the library after validation. Libraries are bounded to 50 banks / 2,000 total presets / 200 presets per bank and 1 MB per imported file. A bank reset restores that bank's supplied channels. Activity history records all detected carrier openings in the observed window, even when another channel is playing, with observed duration, peak level, and detected code. It retains up to 300 observations (the latest 60 are shown) and exports CSV. Stop/retune marks interrupted observations; it does not claim an unobserved transmission ended. Live observations persist; generated test observations are labelled and excluded from saved RF history.

**Try NFM test signal** generates scheduled CU8 transmissions, with overlapping channels: CH 1 has a 1 kHz voice test tone plus 100 Hz CTCSS, CH 2 a 1.5 kHz tone plus DCS 023N, and CH 8 a 2 kHz tone plus 88.5 Hz CTCSS in the other RF window. The 12-second sequence repeats. Run bank monitoring against that source to exercise scanning and parallel activity detection without accessing USB. Tests verify audible tones through the actual WASM/AudioWorklet, subaudible-tone suppression, CTCSS/DCS identification, squelch release, two-window scanning, hold/resume, one audio stream, independent activity history, custom-bank persistence, JSON/CSV export/import, and responsive layouts. Native tests additionally reject noise and voice-only false codes, preserve arbitrary chunk boundaries, and cover positive/negative tuning offsets. **Live NFM reception and improved Pixel 5 operation were subsequently confirmed by the user.** The automated tests above use generated IQ; they do not measure that phone’s thermals or antenna performance.

## ADS-B / Mode S aircraft tracking

Select **ADS-B · 1090 MHz aircraft** to receive 1090ES at **2.4 MSPS**. The separate, lazy-loaded **dump1090-fa WASM** demodulator supports fractional timing, 56/112-bit frames, CRC/PI/address parity and optional conservative one-bit correction (off by default). The aircraft panel includes an interactive **OpenStreetMap** map, tracks/trails, receiver coordinates/range rings, synchronized selection, a sortable table, raw frames and batched diagnostics. Airborne global CPR works without receiver coordinates; surface/local resolution uses explicit reference and age/range checks. Stale fields and unavailable positions are labeled.

Decoding/tracking and IQ/SigMF replay work offline; OSM background tiles require internet and are not downloaded for offline use. **Try ADS-B test signal** generates labeled synthetic aircraft through the actual RF decoding chain. Use a suitable 1090 MHz antenna and adjust existing gain/PPM controls. RF plots can stay hidden. **978 MHz UAT is not supported.** Actual over-the-air and Pixel 5 ADS-B reception still require field validation. See [the ADS-B guide](docs/adsb.md) for supported formats, CPR limits, benchmark results, tests and source/license details.

## OOK / binary ASK

Choose **Decode as… → OOK / ASK · pulse data**, keep or enter the target frequency, and connect the receiver. This is a data-only demodulator; playback is disabled. It supports on/off and two-level amplitude keying, not multilevel ASK or FSK. Channel widths are **10, 25, 50, or 100 kHz** (50 kHz default), independent of the display span. Move the hardware center away from the carrier to avoid the RTL-SDR DC artifact. The live envelope snapshot and threshold line help with level adjustment; short bursts can fall between display updates. Captured bursts retain their pulse train and full high/low durations.

**Automatic threshold** tracks low and peak amplitudes with hysteresis and a −55 dBFS minimum slicing threshold; it needs sufficient amplitude contrast. For weak signals or close ASK levels, choose **Manual** and put the dBFS threshold between low and high. Adjust RF gain without clipping. **Minimum pulse** qualifies both transitions to reject glitches (default 50 µs); **Burst idle gap** closes a capture after continuous low (default 5000 µs). Set the gap longer than any data low interval. A 20 ms startup is ignored. Oversized bursts (2048 runs or two seconds without a delimiter) are discarded until idle; no partial packet is presented as complete.

Raw timings are always retained. Optional **PWM** classifies high durations, **PPM** classifies low durations, and **NRZ** expands runs using an explicit bit period. Enter the short/long durations and optionally invert bits. Timing matches allow ±25%; `?` marks a mismatch. The final idle delimiter is excluded from PPM/NRZ data; trailing NRZ zeros cannot be inferred from an idle delimiter. The **Interpreted bits** area shows paired **Binary** and **Hex** dumps, grouped into bytes with four bytes per line and copy buttons. Hex is MSB-first and preserves complete nibbles for non-byte-aligned packets; a partial final nibble stays in binary brackets, for example `D6 AD [101]` is exactly 19 bits, with no zero padding. Unknown nibbles are `?`, while the binary dump keeps each uncertain bit in place. NRZ byte alignment after an uncertain-length run is tentative. Counts identify partial bytes, uncertain bits, and any interpretation truncation. Dumps and the waveform cover the entire captured signal, including a final high pulse with no recorded low gap. Changing interpretation applies to stored bursts as well. This is configurable bit interpretation, not automatic device recognition or checksum validation; temperature, IDs, button codes, Manchester framing, and other device-specific fields need protocol decoders.

Hover anywhere over the **pulse waveform** to inspect the actual stored high
pulse or low gap duration. The measured interval is outlined and labeled, for
example **High pulse · 280 µs · Bit 2 = 0** and **Low gap · 740 µs · Bit 2 = 0**.
Bits are numbered from 1. Alternating shading marks interpreted symbols:
PWM covers a high pulse plus its following data gap, with the high width making
the bit decision. A final high with no following gap ends at its captured falling
edge. PPM covers the corresponding high/low pair and decides from the low width;
NRZ cells are distributed over their measured run rather than reconstructed from
ideal widths. Unknown decisions keep their raw timing spans.

**Show byte boundaries** adds a divider after every eight interpreted bits,
aligned to the current hex grouping. Hovering a waveform symbol highlights its
binary digit and hex group; hovering a binary digit highlights its symbol, while
a hex group highlights up to eight bits and their waveform spans. A 33-bit packet
keeps its final **[0]** as a one-bit group. Bit and hex inspection also support
keyboard focus and arrow keys. Long dumps scroll internally to the linked bits;
the page does not jump away from the hovered waveform. The final observed idle
delimiter stays in the raw timing table and is omitted from the signal plot.
The interpretation API `interpretBurstWithTiming()` exposes bit values and their
`startUs`/`endUs` source spans, alongside every raw high/low interval.


Keep the newest **100 bursts** in memory, inspect older bursts while acquisition continues, **Export captures JSON** with frequency/filter/options and generated/RF provenance, or **Export pulse data (.ook)** for a selected burst. Pulse files use microsecond high/low pairs following the documented [rtl_433 pulse-data format](https://github.com/merbanan/rtl_433/blob/master/docs/IQ_FORMATS.md). The final low is an observed lower bound, not a measurement of the full silence. Capture history is not persisted across reloads; export it before closing. OOK settings persist locally.

**Try OOK / ASK test signal** generates PWM `A6` at **433.920 MHz**, captured around 433.750 MHz: 500/1000 µs highs, 500 µs lows, once per second, alternating on/off and nonzero-low ASK. Select PWM and apply 500/1000 µs to display `10100110` / `A6` (or `59` with inversion). All test captures are labelled generated, including exports and after stopping. Tests pass actual CU8 through WASM at both offset signs, reject an adjacent carrier and short glitches, preserve chunk boundaries, bound unterminated input, recover OOK and ASK, and exercise settings/history/export/responsive UI. **Live OOK reception was confirmed by the user on November 20, 2026:** ceiling-fan control signals were decoded and used to implement an ESPHome/ESP32 controller with a WRL-10534 transmitter.

`wasm/src/ook.rs` uses the shared mixer/complex FIR/decimator, then a second complex filter and magnitude detector at 120 kSPS, yielding **8.33 µs sample spacing**. Actual edge accuracy also depends on RF bandwidth, filter delay/ringing, signal level, and threshold; narrow filters blur short pulses. Filtering, thresholding, glitch qualification and burst acquisition run in WASM. The module emits typed pulse-message and telemetry events rather than audio. Implementation is original to this project; no rtl_433 decoder code is bundled.

## NXDN48 digital voice

Select **Decode as… → NXDN48 · digital voice** in a 2.4 MSPS CU8 capture. Set **Decoder frequency** to the center of a 6.25 kHz traffic channel and choose **Play audio**. For a demo without hardware, choose **Try NXDN test signal**. The generated IQ alternates 1 kHz and 1.5 kHz tones on talkgroup 42 with a silent privacy-marked call on talkgroup 99.

- **Channel plan & RAN** adds up to seven more frequencies in MHz. All channels inside the usable capture run simultaneously. Keep the primary frequency and additional channels in the same RF window. Frequencies outside it are skipped. Leave the radio access number blank for all RANs, or specify 0 through 63. Applying the plan restarts decoding.
- **Now Playing** lets you solo, mute, pan and adjust gain per channel. **Recent calls** retains up to 60 calls, including the RAN, source radio, destination and voice status. Click a radio ID to name it. **Talkgroups & listening** saves aliases and listening choices separately from DMR and P25.
- **Local transcription** works on live calls and real-time IQ replay with speaker playback on or off. Enable it before a call. It respects **Talkgroups & listening** and the RAN filter. Search the transcripts by radio ID or alias. Fast replay skips transcription.
- **Replay NXDN IQ** accepts raw CU8 plus optional SigMF metadata. A Spectrum recording stores the primary channel, additional channels and RAN in `global["spectrum:nxdn"]`. External SigMF channel annotations labeled NXDN or NXDN48 with a 6,250 Hz span can supply up to eight frequencies. The decoder obtains all call data from the samples. File settings stay separate from the live channel plan. Fast replay skips audio.

The worker uses the shared CPU or WebGPU channelizer, then demodulates 2,400 symbols/s in a separate WASM receiver per channel. It checks frame sync, LICH parity and the SACCH and FACCH1 CRCs, including late entry from four consecutive SACCH fragments. A validated clear voice header opens a per-call AMBE+2 decoder. Lost framing, release or a RAN change closes the gate. Privacy-marked, unsupported and unconfirmed voice remains silent. See the [NXDN Common Air Interface, Part 1-A](https://qsl.net/kb9mwr/projects/dv/nxdn/NXDN-TS-1-A_v0103.pdf) for the air interface and signaling fields.

This monitors known NXDN48 voice frequencies in parallel. It does not follow control-channel grants, retune to other RF windows, decode packet data or support NXDN96. To check a local clear-voice capture, set `NXDN_CAPTURE` to a CU8 file with a matching `.sigmf-meta` sidecar before running `npm run test:browser:nxdn`. The default check uses only generated signals.

## DMR voice, packet data and fleet tracking

Select **Decode as… → DMR · voice & data**, tune the decoder to a 12.5 kHz channel in a 2.4 MSPS CU8 capture, or choose **Try DMR test signal** to follow four synthetic radios. The receive-only decoder monitors both TDMA slots on that carrier. Select **Play audio** for unencrypted AMBE+2 calls. Use **Now Playing** to mute, solo, adjust volume or pan each slot. **Recent calls** shows call history and clickable radio IDs. **Privacy indicated**, **Protected** and **Unsupported** identify why audio was withheld. The [protocol inspector](docs/dmr.md#privacy-and-export) shows the specific signaling behind these labels. **Talkgroups & listening** saves group aliases and listening choices locally.

If you know the frequencies but have no repeater map, open [Additional frequencies](docs/dmr.md#additional-frequencies). Paste up to seven more frequencies in MHz and choose **Apply frequencies**. The decoder monitors both slots on each carrier inside the capture simultaneously. The tuner stays put.

For a Motorola **Capacity Plus** site, expand **Capacity Plus trunk following**. Enter known repeater downlinks in site order or use [Discover channel plan](docs/dmr.md#discover-channel-plan) to scan candidate frequencies on a live receiver. Review the suggested mappings, select **Follow Capacity Plus** and apply the plan. The decoder watches both slots of every mapped in-band repeater at once. A live receiver can retune to announced traffic and moving rest channels beyond the capture. See [setting up a Capacity Plus site](docs/dmr.md#capacity-plus-trunk-following) for the channel numbering and single-receiver limits.

The packet decoder assembles confirmed, unconfirmed, UDT and short data, recognizes supported LIP, LRRP, NMEA, Hytera HDAP, ARS and TMS messages, and inspects IPv4, UDP and compressed UDP/IP.

**Fleet** links verified location reports to a selectable map and table. **Decoder settings** controls protocol recognition, history limits, receiver position and known network prefixes. **Show map** works independently. **Protocol inspector** explains the packet classification. Download diagnostic JSON, GeoJSON positions or verified raw-IP PCAP. Protected payloads are skipped. Use **Replay DMR IQ** with raw or SigMF recordings. See the [DMR guide](docs/dmr.md) for coverage, timestamps, setup, tests and limitations.

## P25 Trunking

Select **Decode as… → P25 Trunking** and enter a **Control frequency** in MHz. The app recalls your last control or starts at the current tuning. A new frequency starts with an empty site and all talkgroups enabled. If needed, the receiver moves its center to bring the control into the capture. Display span only zooms the FFT. Voice following uses the full 2.4 MHz capture.

**Control profile** switches between saved sites. Editing a site name, alias or listening preference saves that profile locally. **Save current control frequency** also saves an unnamed site. Use **Alternate controls** to add other frequencies for the same site. All of its controls share one set of talkgroup and radio aliases, listen rules, voice limit, automatic search and centering preferences, RadioReference database ID and observed talkgroup history. Frequencies are matched in whole Hz. A frequency can belong to only one saved site, so two systems that reuse the exact same control frequency cannot be distinguished by tuning alone. SDRTrunk imports match by control frequency, create a site if needed and reject frequencies spanning multiple saved sites.

**Minnesota ARMER · Ogilvie** is an optional preset with controls at 853.075 and 853.875 MHz, 15 regional aliases and RadioReference system 3508. The first launch after upgrading reads existing ARMER preferences and observations from this browser into the matching profile. The old `spectrum-armer-v1` and `spectrum-armer-seen-v1` keys remain intact. The new app stores sites in `spectrum-p25-v1` and observations under `spectrum-p25-seen-v1:<primary Hz>`.

The C4FM control and Phase I path comes from the Fieldglass reference in `../armer/web`. Phase II adds 6 ksymbol/s H-DQPSK. Both use `sdr-p25` 0.1.0 for framing, FEC and voice codecs in the lazily loaded `p25_bg.wasm` module.

Enable **Automatically find control channel** in Decode as to recover after
control lock is lost for five seconds. It tries learned current-site primary/
secondary controls before saved frequencies, deduplicates candidates and cycles
with a fresh five-second acquisition grace period after each attempt. A locked
channel stays selected. Digital channel changes retain the center where possible;
other candidates use the connected receiver's tuning ranges and usable bandwidth.
Radio aliases and talkgroup/listen policies survive a switch. This optional
preference is off by default and persists locally. Search pauses while recording
IQ, during other receiver changes or if telemetry stalls, and stops when reception
ends or the option is disabled. It does not scan arbitrary frequencies or neighbor
sites. `npm run test:browser:p25-control-search` uses a generated RF carrier
change through the actual read queue/WASM to verify recovery, recording pause,
policy preservation, disable/stop and phone layout; actual site failover remains
an over-the-air validation item.

Connect the receiver and press **Play audio**. The decoder learns broadcast channel plans, reports CRC-validated system/WACN/NAC/RFSS/site data, and follows **four simultaneous clear Phase I/II voice calls** by default. **Simultaneous voice channels** in Now Playing selects **1–8** receivers; choosing one restores single-call listening. The limit persists locally, and older saved configurations default to four. All voices share one loaded P25 Trunking WASM module and the same 2.4 MSPS IQ stream. CPU usage increases with the number of allocated voice receivers. All nonzero talkgroup IDs, including unknown IDs, listen by default with equal priority. An already selected call is not preempted merely because another ID is numerically smaller. Calls outside the current capture remain visible in Now Playing. **Phase I CQPSK/LSM simulcast and encrypted audio are not supported.** Phase I (C4FM/IMBE) versus Phase II (H-DQPSK/AMBE+2) is selected automatically per grant using the broadcast band plan. Phase II also needs the broadcast WACN, system ID and NAC to remove the network scrambling; Now Playing reports when that identity is pending. Two Phase II slots on one RF carrier have independent streams, encryption state and listen/mix controls. Each selected slot counts toward the voice limit. Unknown encryption state is withheld until confirmed clear. Listen toggles apply to the actual transmitted group ID; a patched member does not override a muted group.

The **Talkgroups & calls** panel lists saved aliases and adds discovered IDs automatically. Search, assign names/groups, add IDs, toggle individual entries, choose whether unlisted IDs listen, or use **Listen all / Mute all**. Configuration persists in browser-local storage. The panel retains up to 2,000 observed talkgroup IDs and 60 rows of recent calls. Generated observations are kept separate and never saved as received traffic. Name edits do not reset synchronization; listen-policy changes silence disabled groups without resetting other voice receivers or control state.

**Now Playing** shows frequency, talkgroup, current alias, source radio ID, text/color status and per-talkgroup audio controls. The control channel stays at the top in amber while CRC-valid control data is arriving. Multiple playing streams are green; eligible assignments awaiting a decoder say **Waiting for voice slot**. Encrypted calls are pink, muted/out-of-capture calls gray, and unresolved/unknown/unsupported states purple. A selected clear stream says **Audio paused** until playback is enabled. Playback identity includes both frequency and call generation, so a reused channel cannot inherit another call's playing status. **Mute**, **Solo**, volume and left/center/right pan change playback without restarting reception or releasing decoder slots. **Clear solo** remains available if the soloed call ends, and **Reset mix** restores all playback controls. Mix controls reset when changing profiles. Listen policies and voice limits persist.

The P25 Trunking adapter resamples each 8 kHz voice stream to 48 kHz and tags it with the RF timestamps of the audio and the IQ block that produced it. The AudioWorklet mixes up to 16 live or retiring streams on a shared timeline, with a peak limiter for overlapping speech. Playback targets 320 ms from the RF timestamp, including 180 ms of Phase I voice data and up to 27 ms of block collection. This leaves roughly 110–140 ms for delivery jitter on Phase I. The mixer synchronizes again after idle periods, refills after a late packet and trims a backlog above 500 ms. Lost voice frames leave silence, muted streams keep advancing, and ended calls drain independently.

If a call sounds choppy, expand **Audio timing** below **Recent calls**. The panel keeps the latest 20 timing events in memory during playback, including the session time and talkgroup. **Late delivery** shows how far past its scheduled start a packet arrived. **Decoded gap** measures missing time between packets in the same stream. **Backlog reset** shows how far the mixer advanced to catch up. **Phase I concealment** totals 20 ms frames the voice decoder repeated or muted inside one packet, excluding encoded silence. The Phase II decoder does not expose this count. Event durations do not measure audible silence or prove RF loss. The log requires no audio or IQ recording.

The native decoder tracks up to **128 current voice-channel assignments**, including muted, encrypted and out-of-capture grants. Reusing a channel for another talkgroup replaces its prior source/encryption metadata and creates a fresh voice decoder/stream. Decoded voice activity refreshes the assignment and a decoded TDU terminator removes it immediately; otherwise it expires after **four RF seconds** without a grant or voice update. Control lock has a **two RF second** timeout. If receiver telemetry stops entirely, a **2.5-second browser watchdog** clears the active rows and lock indication. Stopping the receiver clears the table immediately. Current rows are separate from call history and are not persisted. Native/unit tests cover overlapping RF carriers, bounded allocation, independent call termination, policy continuity, timestamp alignment, missing LDUs, mixer clipping protection and 30 seconds of stable playback latency. Browser tests verify four generated voice carriers through actual WASM/audio playback, mute/solo/pan/volume, live voice limits, persisted configuration, aliases, signal loss, and responsive layout. These fixtures exercise IMBE with codec test data rather than intelligible speech or a new over-the-air multi-call reception.

**Decode as… → P25 Trunking → Auto-center active talkgroups** is enabled by default, including for saved settings created before this option existed. It uses recent enabled Phase I/II assignments to find a 2.4 MHz window covering more distinct talkgroups, with channel-filter margins. Disabled, encrypted and stale assignments do not drive retunes; unknown encryption states may be captured to establish whether they are clear. Every candidate retains the control channel, and the optimizer can protect a set of voice frequencies. Since hardware tuning resets RF demodulation, the app **waits while any clear call is playing audibly** before considering an automatic center change. Ties prefer clear calls, avoid placing a channel on the tuner center/DC spike, and balance signals within the window. A center changes only for a strict coverage improvement that remains stable for **800 ms**, with at least **five seconds** between automatic moves and a five-second grace period after manual tuning. Display zoom is independent.

Center-only changes drain old USB reads and reset RF-dependent DSP/audio queues while retaining band plans, system information, active assignments, sample time and decoder counters. The control frequency stays fixed. Hardware retuning can briefly interrupt audio. Auto-centering pauses while preparing, recording or saving IQ so a recording's center and SigMF metadata stay consistent, then resumes afterward. The checkbox can be disabled without resetting reception, and its setting persists. A single receiver cannot include arbitrarily distant channels alongside the control channel; frequencies whose span exceeds the usable 2.4 MHz window remain outside capture.

`npm run test:browser:p25-auto-center` exercises actual generated IQ through the worker/WASM, moves a reachable voice from outside to inside capture, verifies restored audio and retained decoder state, checks independent zoom, records ten RF seconds without a center change, validates the saved metadata, and verifies automatic resumption and preference persistence. Unit tests compare the optimizer against a full grid search and cover control/audio retention, unreachable channels, unique talkgroups, filtering and hysteresis. Native tests cover center-only state preservation, and transport tests cover draining USB reads and recording/tuning exclusion. The user confirmed working live-hardware auto-centering on November 23, 2026; the automated retuning and recording tests use generated IQ.

The P25 Trunking panel has two collapsed accordions: **System summary** and **System broadcasts**. The summary is assembled from received control messages, like SDRTrunk's activity summary. It includes network WACN/system/NAC/LRA; current RFSS/site and active-connection status; primary/secondary control channels with downlink and uplink frequencies; neighboring sites and their status flags; frequency-band base, bandwidth, spacing, signed transmit offset and FDMA/TDMA slots; station ID/license; and active patch members with expiry. IDs show both hexadecimal and decimal values, including zero-valued LRA. Rx NAC on neighbor rows belongs to the control channel carrying the announcement, not a separately measured neighboring site's NAC. Frequencies are shown in MHz to 1 Hz precision.

The native decoder retains typed information independently of the message log and resolves channel frequencies against its learned band plans. Announcements received before their band plan become resolved when that plan arrives, including signed uplink offsets and explicit secondary uplink channels. Current-site secondary channels are filtered by RFSS/site, neighbor identities update in place, and patch groups expire using RF stream time. Standard single-block TSBK broadcasts and explicit secondary-control TSBKs are supported; multi-block AMBTC network summaries and over-the-air radio/talker aliases are not decoded yet. The alias section states that limitation rather than reporting an empty decoded alias directory. Editable talkgroup aliases remain separate.

Motorola **Base Station Identification (BSI)** can carry a readable callsign and its identification channel. It is a periodic manufacturer-0x90 / opcode-0x0B message with eight packed six-bit characters. Some sites send an empty field; the summary distinguishes waiting, empty and invalid character encodings. The ID channel does not cause a retune or start a voice call. [SDRTrunk's BSI parser](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/module/decode/p25/phase1/message/tsbk/motorola/osp/MotorolaBaseStationId.java) and its [RFSS status parser](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/module/decode/p25/phase1/message/tsbk/standard/osp/RFSSStatusBroadcast.java) independently document the wire layouts; parsing and descriptions here use the existing MIT-licensed sdr-p25 crate.

**Recent calls** keeps the last 60 transmissions below Now Playing, newest start first. Grants and voice frames update one row per receiver assignment, even when several talkgroups or Phase II slots are active. A new assignment, a change between known radio IDs, or a gap of more than three seconds since the last timed observation starts a new row. An update with no radio ID preserves the known talker. The separate talkgroup counter includes every grant received.

**Time (UTC)** shows when the receiver first observed the transmission, using the browser clock and the event’s position in the sample stream (for example, `21:54:30Z`). **Duration** measures the observed span in seconds. A grant-only row tracks the latest grant, including calls outside the capture. Once voice arrives, the last voice frame determines the end time, so trailing grants cannot extend it. Encryption labels are **Unencrypted**, **Encrypted**, or **Pending** until established. A grant that omits encryption information retains the confirmed state. Voice or active-call evidence can resolve a pending grant on the same assignment. Now Playing labels Phase I or Phase II and its slot number.

Phase II validation uses synthetic raised-cosine H-DQPSK with separate 1 kHz/1.5 kHz AMBE+2 tones in the two slots, network scrambling, carrier/sample-clock error, and arbitrary sample chunk boundaries. Unknown/encrypted traffic stays muted. Run `npm run test:p25-phase2` for the native/generated-IQ and actual WASM checks, followed by `npm run test:browser:p25-phase2` with the dev server running for audio playback and desktop/mobile layout checks. Over-the-air Phase II audio still needs confirmation; these fixtures are not recorded radio speech.

**System broadcasts** shows a compact table only when expanded, sorted by numeric opcode, then manufacturer and payload: decoded description, opcode/manufacturer, repeat count, last RF stream timestamp and expandable raw data. A green indicator in the first column lights for 450 ms whenever that opcode/manufacturer is received, including other payload variants of the same opcode. It expires on browser time even if samples stall, and uses no timer while the accordion is collapsed or reception is stopped. It retains the latest **24 distinct messages**, folding repeats into a count. Only clear CRC-valid blocks enter either view. Summary state resets with receiver/decoder configuration, remains available when stopped and is not saved as an alias. The generated fixture advertises **TEST123**, system **40F / BEE07**, RFSS/site **5/75**, primary **853.075 MHz**, secondary **853.875 MHz**, neighbor **1/6 at 852.4625 MHz**, and 800/700 MHz band plans, all labeled test data. Native tests cover trust gates, empty/unmapped callsigns, late band plans, explicit unresolved uplinks, neighbor updates and patch expiry. Browser checks exercise the real WASM summary, collapsed message table and existing audio/listen controls. Live summary reception still needs confirmation.

**Radio aliases:** click a radio ID in Now Playing, Recent calls, or a talkgroup’s last activity to edit its name and optional group in a shared dialog. The numeric ID stays visible beside the name. Save, Cancel/Escape, and Remove alias are available; edits save locally with the P25 Trunking configuration and leave voice playback running. IDs use the P25 24-bit range (1–16777215), independently of 16-bit talkgroup IDs.

SDRTrunk imports and exports include APCO25 `radio` and `radioRange` identifiers with their names and groups, using the selected site’s alias list. Imported radio aliases merge by exact ID/range, with explicit imports replacing matching entries and other saved radios retained. Exact IDs override ranges; editing an inherited range alias creates an alias for that individual radio, and removing that override reveals the range alias again. Exports split overlapping radio ranges into unambiguous identifiers without expanding the whole ID space. The identifier layouts follow [SDRTrunk’s radio alias types](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/alias/id/AliasID.java).

**Export SDRTrunk XML** writes a new version-4 playlist containing the current/saved control frequencies, alias names/groups, and listen policy (`priority=-1` for muted IDs, `100` otherwise). Non-overlapping ranges cover otherwise unlisted IDs so the default policy survives interchange. **Import SDRTrunk XML** accepts version 3/4 playlists, lets you select a supported Phase I C4FM tuner channel, and imports aliases, ranges, and explicit mute settings. It does not import SDRTrunk's call-ranking priorities, recordings, or unrelated protocols. Original files are never modified. Talkgroup export was also verified using SDRTrunk 1.0.0's actual Java playlist parser.

Control demodulation and CRC candidate selection match the Fieldglass reference receiver in `../armer/web`. `npm run test:fieldglass` compares the actual built WASM modules using identical clean/noisy CU8 at center frequencies **852.400 MHz** and **853.850 MHz**, with a **853.075 MHz** control channel. It requires identical counters and protocol events, including corrections and timestamps, after excluding local assignment IDs and descriptive control metadata. The optional capture comparison also exercises small/USB-sized chunks. The panel reports **recent valid blocks/second and candidate rejection percentage over approximately five seconds of RF stream time**, alongside session totals. Candidate rejection is neither BER nor the percentage of all transmitted packets lost.

Each completed USB transfer is replaced before its IQ is dispatched. RTL-SDR keeps eight transfers posted during P25 Trunking reception so the receiver can keep sending IQ through roughly 191 ms of browser scheduling delay. The extra transfers can take up to about 164 ms longer to drain when retuning or stopping. Results remain in request order. Hardware configuration temporarily drains the remaining reads, applies tuning/gain, resets the endpoint and decoder, and resumes. Stop drains outstanding transfers before releasing USB. Tests cover immediate refill, ordered delivery, tuning boundaries, overload, and unplugging. These transport behaviors are covered by automated tests; live reception was subsequently confirmed by the user as described below.

**Alias directory → RadioReference** optionally retrieves talkgroup aliases for the numeric database ID in the system’s RadioReference URL. This ID is separate from the P25 system ID broadcast by the control channel. RadioReference's [official API requirements](https://support.radioreference.com/hc/en-us/articles/18844460198932-Database-Web-Service-API) require an approved developer application key and a Premium account. Set `RR_APP_KEY` on the Go API (see the Docker/local API instructions above), start it, and reload. Enter your RadioReference username/password in the panel. The application key stays on the API server; credentials travel over HTTPS to RadioReference, are cleared after each request, and are not persisted. Returned aliases preserve custom/imported names and listen choices. SOAP parsing and the browser flow are tested with mocked responses; **authenticated upstream lookup has not been verified without credentials**. Static-only hosting needs the Go API behind a same-origin `/api` proxy to enable this optional lookup. Manual aliases and playlist import/export work offline.

**Try P25 Trunking test signal** creates CU8 C4FM IQ containing CRC-valid control/site/network, neighbor/secondary channels, two band plans and TEST123 base-station ID messages, two clear groups, an encrypted grant, and an out-of-band grant. It runs through the real WASM demodulator/FEC/IMBE decoder and AudioWorklet. Its vocoder frames are test data, not intelligible speech or received traffic. Tests verify only clear enabled groups produce PCM, muted groups still appear in control events, and the exported XML round-trips the full 1–65535 policy. The 20-second RF recording from the reference project produces **41 valid / 133 rejected control candidates in both built decoders**, with identical protocol events: system **40F**, WACN **BEE07**, RFSS/site **5/75**, NAC **40C**. This old recording contains poor RF and is not a measurement of current live reception. It has no usable voice grants. Clean generated IQ at both tested center frequencies produces **48 valid / 0 rejected** over 1.25 seconds in each decoder. **Live Minnesota ARMER reception and audible voice playback were confirmed by the user on November 20, 2026**, after the transport and Fieldglass-parity changes. The working settings were center **853.850 MHz**, control **853.075 MHz**, manual gain **22.9 dB**, and **0 PPM**. Reported counters were **4,447 valid / 7 rejected** (approximately **0.16%** rejected overall), with **40.0 valid blocks/s** and **0.0% rejected** in the latest five-second window. This confirms the live WebUSB → WASM P25/IMBE → browser audio path; it does not establish which individual change accounted for the improvement.

## WWV at 25 MHz

Select **Decode as… → WWV · NIST time code**. The default preset sets the hardware center to **25.050 MHz**, decoder to **25.000 MHz**, display span to **150 kHz**, and channel width to **10 kHz**. The 50 kHz hardware offset keeps the carrier away from the RTL-SDR's DC notch; it does not change the station's actual frequency. Click **Connect RTL-SDR**, then **Play audio** to hear AM ticks, tones, and announcements while the 100 Hz code decodes independently.

The digital panel displays the measured pulse duration, binary zero/one/position markers, 60-second frame, UTC date/hour/minute, day of year, DUT1, raw DST indicators, leap-second warning, and valid/rejected frame counts. It follows [NIST's digital time-code diagram and broadcast description](https://www.nist.gov/pml/time-and-frequency-division/time-distribution/radio-station-wwv/wwv-and-wwvh-digital-time-code). The code starts 30 ms after each second: approximately 170 ms for zero, 470 ms for one, 770 ms for a position marker. Second zero has no 100 Hz pulse. The decoder identifies that reference gap, validates position/reserved bits and BCD/calendar ranges, then requires **two consecutive frames advancing exactly one minute** before reporting confirmation. The code has no checksum.

Allow up to about **two minutes for the first complete candidate and three for confirmation** from an arbitrary start. The timestamp is the **start of the decoded minute frame**, received near the end of that minute. It is not an extrapolated live clock. No computer time, network time, or operating-system clock changes are involved. No absolute timing/propagation calibration is claimed. The century is assumed to be 2000–2099 because the broadcast supplies two year digits. Positive/negative leap-second minute handling and deep-fade combining are not implemented; malformed frames or cadence loss cause reacquisition. DST bits are displayed without applying a local-time interpretation.

NIST's [25 MHz WWV broadcast](https://www.nist.gov/pml/time-and-frequency-division/time-distribution/radio-station-wwv) is experimental and can be interrupted. The disabled 2.5/5/10/15/20 MHz presets are below this tuner's current 24 MHz minimum and require appropriate HF hardware or an upconverter. AM audio or a carrier alone does not establish that WWV was received. Strong broadcast-FM mixer images can still appear in the RF capture; the WWV channel filter and time-code validation are separate from the spectrum display.

**Try WWV test signal** generates a fixed, explicitly labeled 2026-11-20 test transmission in CU8 IQ. Its default **16×** mode exercises the same WASM channelizer/AM demodulator/pulse/frame decoder at accelerated stream time, with audio muted. Choose **1×** to hear generated AM audio. The source begins at second 58 of 12:33 UTC: the first complete candidate is 12:34, then 12:35 confirms it. Actual speed is CPU-limited. Synthetic provenance remains visible after stopping so a test timestamp cannot be mistaken for RF reception.

Validated: the full generated IQ path confirms the expected UTC/date/DUT1 in Chrome, AM audio plays at 1×, corrupt position markers are rejected, and noise or an unpulsed 100 Hz tone does not create a timestamp. The actual WASM also passes NIST's published example (2001/day173/21:10/+0.3), arbitrary starting phase, stream boundaries, loss of synchronization, and WFM regression checks. **Live over-the-air WWV reception has not yet been verified.**

The shared runtime `dsp_core_bg.wasm` channelizer serves WFM, AM, OOK/ASK, WWV, and rtl_433; small FIR helpers share Rust source in `wasm/src/dsp.rs`, AM and WWV additionally share the envelope detector in `wasm/src/am.rs`. WWV uses two-stage complex filtering/decimation (2.4 MSPS → 240 kHz → 48 kHz), envelope AM detection with slow carrier normalization, then quadrature 100 Hz recovery and pulse/frame validation. Its offline `process_audio()` entry accepts centered AM audio at 48 kHz for protocol tests; it does not bypass IQ processing in the app's generated-source/browser test.

## GOES HRIT / EMWIN weather imagery

Select **GOES · HRIT / EMWIN** in **Decode as…** to tune **1694.1 MHz**. Use a fixed L-band dish and filtered LNA for live reception at **2.4 MSPS**. To explore without hardware, choose **Try GOES test signal** or open **Replay GOES IQ** for a recording. The local receiver recovers grayscale scans, bulletin text, weather graphics and downloadable files. It displays frame lock, carrier offset, error correction, packet health and per-channel activity. [Reception, replay, decoder details and validation](docs/goes.md).

## Meteor-M satellite imagery

Select **Meteor-M · LRPT satellite** in **Decode as…**. It uses the existing shared 2.4 MSPS RTL-SDR stream and the working `../meteor-m` WASM decoder, including modern OQPSK/72k/NRZ-M, legacy QPSK, frequency/Doppler correction, reacquisition, Viterbi/RS and JPEG image reconstruction. The dedicated panel displays constellation and frame/packet/FEC diagnostics, progressive grayscale channels, optional contrast, image zoom/pan/fit, and original-pixel PNG export. Use your existing V-dipole; verify downlink/mode before a pass.

**Replay recorded I/Q** streams raw CU8/CS16/CF32 or stereo IQ WAV through the same worker/plugin at the recording’s actual rate, with seek/duration and separate replay tuning. It imports Spectrum SigMF metadata and the reference app’s capture/recovery profiles, including original-time Doppler. Live settings are preserved. **Estimate frequency bias** measures the received signal during live reception or replay; with a file selected, it can start a one-shot measurement replay. **Automatically adjust frequency bias** defaults to enabled and starts when orbital Doppler correction is configured. It rejects unreliable measurements, preserves imagery/counters, and leaves the saved manual bias unchanged until explicitly applied. New Meteor IQ recordings retain transmission/orbit settings in an optional SigMF extension. **Refresh TLE** uses the optional Go API without a RadioReference key; pasted/saved elements work offline.

See [Meteor usage, modes, architecture and validation](docs/meteor.md). Public legacy and local modern recordings match the reference’s exact frame/packet counts and image hashes. Fresh over-the-air reception in this integrated app remains to be verified. Interleaved 80k is retained as experimental; the reference provides raw grayscale channels, not registered RGB composites or calibrated/georeferenced products.

Live Meteor Doppler correction now defaults on when a valid, matching TLE no more than 14 days old is available. Refresh or paste the elements, verify your observer location, and apply Meteor settings. Explicit on/off choices persist; imported historical capture and replay settings retain their original behavior. Existing saved preferences using the old off default adopt automatic correction when usable TLE data is present.

## Linux USB access

If the DVB TV driver owns the USB interface, close SDR software, then run:

```sh
bash scripts/prepare-usb.sh
```

This helper temporarily unbinds only `dvb_usb_rtl28xxu` interfaces on matching Realtek receivers, using sudo. It does not blacklist a driver or install persistent configuration. Replugging may let the TV driver reclaim the device. Normal app startup does not run this helper or change permissions. Your account also needs access to the USB device (usually a distribution RTL-SDR udev rule).

## Architecture and adding a decoder

- `src/App.tsx` provides one analyzer model to the panels in `src/app/`. The hooks in that directory own the UI state and subscriptions. `src/app/createFrameHandler.ts` routes decoder events, sends audio straight to the player and batches display updates.
- `src/radio.ts` exposes the `RadioSession` API. Live input in `src/radio-input.ts` replenishes reads continuously (eight for RTL-SDR with GPS or P25 Trunking, two otherwise). File input uses `src/radio-replay.ts`. Both share the bounded worker queue in `src/radio-runtime.ts`. Overload stops reception explicitly to preserve IQ continuity. Tuning drains outstanding transfers before configuration and discards results from old revisions.
- `src/decoders.ts`: discoverable manifests declaring bandwidth, sample-rate and input-format requirements plus typed output capabilities and hardware compatibility checks. Fixed-rate audio/data pipelines use 2.4 MSPS CU8. Spectrum, GPS, AIS, GOES and Meteor additionally accept live/replayed CS16/CF32 at their declared rates. Incompatible formats are rejected explicitly.
- `src/dsp/plugins.ts`: lazy decoder factory registry, with per-decoder adapters in `src/dsp/*-plugin.ts`. These create worker-owned decoder instances with `process()` and `dispose()`. Configuration creates a fresh instance. Each returns a list of typed events; audio is optional. `src/types.ts` declares audio, protocol telemetry, time-code, and synchronization events. Meteor emits owned image patches, constellation/decoder diagnostics and lifecycle reset events. Audio specifies 48 kHz interleaved stereo, source sample position, and transfer ownership. AM emits audio alone; WWV emits AM audio and structured time-code/status; WFM emits stereo audio and pilot telemetry. P25 Trunking emits audio, control/call messages, and receiver telemetry, with a live policy-update method that retains control synchronization.
- `src/recording/`: local scheduling, PCM and Ogg Opus writing, bounded IQ capture, library, folder and download destinations, and SigMF metadata. For IQ recording, the worker transfers the original input buffer back after DSP; the recorder owns it through the write. Capture IDs reject stale buffers across recordings. Normal operation does not return IQ to the main thread.
- `src/dsp/capture.worker.ts`: format-aware FFT, power/clipping, source sample clock and recording-buffer ownership. It transfers each original IQ buffer to the decoder worker and back without cloning it. During a new decoder download, live buffers continue through spectrum/recording without decoding; synthetic generation waits for its decoder to load.
- `src/dsp/decoder-host.ts` / `decoder.worker.ts`: disposable child worker and lazy plugin loading. Changing protocols terminates the old decoder worker, making its WASM instances, memory and JS caches eligible for reclamation, while retaining capture. Same-protocol settings changes reuse the worker but recreate native state. P25 Trunking center-only moves and live policy changes preserve native state; NFM hold updates also retain it. Stop terminates capture and its child. Optional synthetic sources load only when requested. Browser tests observe old workers closing and ensure they do not accumulate.
- To add a decoder, add its manifest, feature-isolated native build (or external engine), plugin adapter and dynamic factory import. UI/metadata modules must not import native glue. Binary events own their buffers and never reference freed WASM memory.
- `wasm/src/wfm.rs` plus the shared core: WFM oscillator/mixer → 71-tap complex FIR and 5× decimation → 81-tap complex channel FIR and 2× decimation → phase-difference FM discriminator at 240 kHz → coherent 19 kHz pilot recovery / regenerated 38 kHz difference demodulation → matched 161-tap 15 kHz sum/difference filters and 5× decimation → 38 kHz discriminator-response correction / L/R matrix → per-channel de-emphasis/DC removal → interleaved 48 kHz stereo PCM. The pilot detector requires sufficient level and phase coherence for 80 ms, releases after 20 ms of loss, and fades separation over 40 ms. The phase relationship follows [ITU-R BS.450, §2.2](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.450-2-199510-S!!PDF-E.pdf). State persists across USB blocks; RF/filter/de-emphasis configuration changes reset it with a short muted warmup. Mono/stereo and multiplex-view changes preserve it. The optional full-rate multiplex tap sits immediately after the phase-difference discriminator and before the pilot/audio branches.
- `public/audio-worklet.js`: bounded stereo audio FIFO with a 60 ms prebuffer, separate timestamped P25 Trunking mixer, and independent left/right interpolation to the actual audio device sample rate. Pause/stop/configuration changes flush queued audio.
- `src/components/Spectrum.tsx` hosts the spectrum and waterfall. `src/components/useSpectrumPlot.ts` coordinates the drawing helpers and crops to the selected display span. FFT processing stays off the main thread.

The WebUSB library and receiver/worker/canvas patterns follow the local reference apps at `../armer/web` and `../meteor-m`. The WFM decoder is implemented for this project. The underlying driver API is documented at [jtarrio/webrtlsdr](https://github.com/jtarrio/webrtlsdr); Chrome's requirements are described in [Access USB Devices on the Web](https://developer.chrome.com/docs/capabilities/usb).

### WASM module boundaries

Every decoder has a separate, lazily instantiated binary; selecting an idle decoder only changes metadata and does not download WASM. Spectrum-only reception loads no WASM. The old combined `spectrum_dsp_bg.wasm` is no longer shipped.

| Selected decoder | Loaded WASM binaries | Approximate uncompressed bytes |
| --- | --- | ---: |
| None | None | 0 |
| ADS-B / Mode S | `adsb` | 57 KB |
| AM | `dsp_core` + `am` | 82 KB |
| WFM + RDS/RBDS | `dsp_core` + `wfm` | 131 KB |
| NFM | `nfm` | 127 KB |
| OOK/ASK | `dsp_core` + `ook` | 150 KB |
| WWV | `dsp_core` + `wwv` | 152 KB |
| P25 Trunking | `p25` | 509 KB |
| GOES HRIT / EMWIN | `goes` | 106 KiB |
| Meteor-M LRPT | `meteor` | 48 KB |
| rtl_433 | `dsp_core` + `rtl433` | 626 KB |
| GPS L1 C/A and L2C | `gps_simd` (or portable `gps`) | 1,003 KiB (609 KiB portable) |
| NXDN48 digital voice | `dsp_core` + `nxdn` + `dmr_voice` | 208 KiB |
| DMR voice & data | `dsp_core` + `dmr` + `dmr_voice` | 5.8 MiB |
| AIS maritime | `ais` | 44 KB |

Enabling EAS/SAME additionally loads the separate `same` module (about 1.27 MB uncompressed / 424 KB gzip), shared by compatible audio receivers in that worker. It is disabled by default.

Select **GPS · L1 C/A & L2C GNSS** under **Decode as**, then choose **GPS signal**.
L1 C/A at 1575.420 MHz uses LNAV. L2C at 1227.600 MHz uses the CM data
and CL pilot codes and CRC-validated CNAV. Each band can deliver an independent
position and clock solution from RF alone. Switching retunes the single
receiver and clears the previous solution. Live L1 and L2C keep separate
[hexadecimal orbit caches](docs/gps.md#faster-live-restarts) for faster restarts.
Both require fresh broadcast timing. Replay always starts cold.

Start with 2.4 MSPS, an antenna for the chosen band and a clear sky view.
Use an external bias tee if the active antenna requires power. Both bands
default to 16 tracking channels. Saved limits remain in effect under
**Advanced acquisition**. The panel includes correlation plots, satellite
status, a sky plot, an optional OpenStreetMap view, coordinate copying,
observation export and CU8/CS16/CF32 SigMF replay. The browser selects
one SIMD or portable GPS engine and paces acquisition in a separate worker.

See [GPS setup and validation](docs/gps.md) and the
[L2C receiver and replay guide](docs/gps-l2c.md).

AIS monitors 161.975 and 162.025 MHz together, with vessel/static/voyage decoding,
an OSM map, trails, a local MMSI registry, raw inspection, fragmented NMEA export,
and CU8/CS16/CF32 SigMF replay. Its lazy C/WASM receiver shares the existing worker
pipeline and the Leaflet map component used by ADS-B. Read [AIS setup, supported
types, validation and limitations](docs/ais.md). Public recorded IQ is validated;
local maritime reception and performance on an actual Pixel 5 still need testing.

These are download sizes, not total RAM measurements. Each active instance also has linear memory and runtime state. Browser HTTP/compiled-code caches are browser-managed; terminating a worker does not promise immediate physical RAM release.

`wasm/Cargo.toml` uses isolated features to build the Rust binaries from one maintained source tree. `scripts/build-wasm.sh` enables exactly one feature per release artifact; only P25 Trunking enables `sdr-p25`. Default features enable everything for native regression tests, never for the app's release binaries. Reusable FIR helpers share source and only required code is linked into a decoder. The high-rate FIR mixer/filter/decimator is physically shared at runtime through `dsp_core`, rather than copied into each AM/WFM/WWV/OOK binary. AM and WWV also reuse the same envelope-detector source.

Composition uses JavaScript's block-level adapter calls: CU8 2.4 MSPS enters the core, which outputs normalized F32 complex IQ at 240 kSPS, then the selected decoder emits owned PCM/events. rtl_433 uses the core's signed-16 IQ output. The core and decoder have separate linear memories, so reduced-rate baseband is copied between them; no per-sample JS calls or JSON IQ serialization occurs. This avoids allocator coupling and works with both Rust/wasm-bindgen and upstream C/Emscripten. Meteor retains its original frequency translation/FIR/RRC front end inside its C module, and normalizes input directly into a reused native float buffer. ADS-B consumes full-rate CU8 directly into its isolated envelope/PPM C module, without the shared channelizer. NFM's CIC/squelch pipeline and P25 Trunking's Fieldglass-compatible multichannel CIC/FIR pipeline remain inside their respective modules to preserve their sample clocks and decoding behavior.

## Verification

The [validation matrix](docs/validation.md) distinguishes generated tests, recorded
real RF and user-confirmed live operation, and lists the remaining field work.

See [AGENTS.md](AGENTS.md) for the coding and testing standards. Run
`npm run test:release` locally before pushing to `master`. It checks source
structure and test pairing, runs type-aware Oxlint (including Prettier),
frontend, Go API, DMR, Python bridge and shipped WASM tests, then builds the
app and runs desktop, mobile and offline browser checks. GitHub Actions publishes without running tests.
Pull requests do not trigger the publish workflow.

Use Go 1.26.8 or newer for the DMR tests and install Chromium with `npx playwright install chromium`
or set `CHROME_PATH` to an installed Chrome executable. Install
`bridge/requirements.txt` in a virtual environment and set `PYTHON` to its
interpreter. The checks start their own local servers and generated radio
sources and close them afterward. See the [improvement roadmap](docs/roadmap.md)
for follow-on work.

```sh
npm run check:standards  # Matching frontend and Go tests, React component structure
npm run typecheck        # Strict TypeScript without bundling
npm run lint             # Type-aware Oxlint and Prettier for maintained JS and TS
npm run lint:fix         # Apply automatic fixes, then review the diff
npm run format:check     # Check formatting alone
npm run format           # Format JS and TS with Prettier
npm test                 # Tuning/FFT mapping, USB lifecycle and failures, audio resampling
npm run test:api         # Go SOAP/HTTP, bounds, origin checks, credential handling and vet
npm run test:wasm        # Native tests, isolated-module exports and actual WASM decoding
npm run test:gps         # Actual GPS WASM: noisy RF, tracking, loss/reacquisition, no-fix
npm run test:gps-l2c     # CM/CL, CNAV, outages, timing, noise and memory
npm run test:browser:gps-l2c # Signal switching, replay, export and mobile layout
npm run test:browser:gps # GPS controls, generated RF and optional real/position replay
npm run test:ais         # Actual dual-channel AIS WASM, impairment tests and bounded-memory benchmark
npm run test:dmr         # Go protocol tests, vet and the JS/WASM decoder boundary under Node
npm run test:browser:nxdn # NXDN48 playback, aliases, responsive controls and optional local replay
npm run test:browser:dmr # DMR voice, Capacity Plus, fleet, exports, mobile, replay and optional tcpdump
npm run test:browser:notes # Local Markdown notes, tuning, recording and replay guards, mobile layout
npm run test:browser:ais # AIS RF → registry/map, offline, exports, mobile, replay and UI CPU stress
npm run test:browser:goes # GOES IQ through WASM, image and file downloads, loop, mobile and replay
npm run test:browser:goes-live # Real-time 2.4 MSPS virtual RTL-SDR through the live GOES receiver
npm run test:meteor       # Actual Meteor WASM, public real IQ/pixel hashes and synthetic transport
npm run test:browser:meteor # Meteor replay, images/PNG, restart, mobile and performance
npm run test:browser:meteor-bias # Manual estimate, automatic bias, noise rejection and live controls
npm run test:browser:modules # Per-decoder runtime loading (offline precaching disabled), worker disposal
npm run test:browser:pwa # Self-hosted installability, offline cold decoders/audio, update and retry checks
npm run build            # Strict TypeScript and production build
npm run check            # Frontend/API tests, native/actual WASM checks, and production build
npm run test:browser     # WFM regression; dev or preview server must be running
npm run test:browser:multiplex # Multiplex plot, RDS, mono and playback continuity
npm run test:browser:rds       # Alias for the combined WFM/multiplex/RDS browser checks
npm run test:browser:wwv # Actual CU8 AM IQ -> WASM -> confirmed time code and AM audio
npm run test:browser:am  # Standalone AM audio, bandwidths, tuning, playback controls
npm run test:browser:recording # IQ save/metadata and saved-file offline decode
npm run test:browser:ook # OOK/ASK pulses, bits, thresholds, history and exports
npm run test:browser:ook-inspection # Edge timing, linked bits/bytes, partial captures
npm run test:browser:nfm # NFM audio/codes, parallel monitoring, scanning, history, banks
npm run test:browser:p25 # P25 IQ/audio, talkgroup policies, aliases and XML interchange
npm run test:browser:p25-profiles # Migrate existing settings, switch sites, test imports and directory lookup
npm run test:browser:p25-multi # Four simultaneous calls through WASM, worker, mixer and UI
npm run test:p25-multi  # Timestamp alignment and 1/4/8-channel WASM CPU benchmarks
npm run test:dsp-performance # Tone/noise throughput; optional DSP_BASELINE_DIR for before/after WASM
npm run test:browser:live-dsp # Vite dev server: continuously paced live input + audio under CPU throttling
npm run test:fieldglass    # Exact parity with the actual ../armer/web WASM module
```

`test:fieldglass` defaults to the reference WASM in `../armer/web/src/wasm`; set `FIELDGLASS_WASM_DIR` for another location. Set `P25_CAPTURE` to a CU8 file to compare recorded IQ too, with `P25_CENTER` set to its capture center (default 852400000 Hz). The control frequency is 853075000 Hz. This comparison does not access USB or change the reference app.

Browser tests use `/usr/bin/google-chrome`; set `CHROME_PATH` to override, and `APP_URL` to test another local port. Tests use actual Worker/WASM/AudioWorklet code and measure the rendered audio through a Web Audio analyser. They verify separate 1 kHz left / 2 kHz right output with at least 25 dB channel separation, stereo pilot lock, forced mono, display-only zoom, channel selection and isolation, both frequency-offset signs, de-emphasis, view freeze, decoder switching, PNG download, waterfall history, stop/restart, and layouts at 390/768/1024/1440 pixels. Screenshots and results go in ignored `artifacts/`.

An optional hardware integration test opens Chrome and **uses the attached receiver**:

```sh
npm run test:usb
```

Choose the receiver in its USB picker. On Linux the test launches Chrome with X11; a graphical desktop is required. It checks actual 2.4 MSPS reads, WFM PCM generation, hardware tuning, independent display span, PPM, audio start, and USB release/reconnect. This test is excluded from `npm run check`.

Verified on the connected **Nooelec NESDR SMArt v5-C**: more than 11 million live IQ samples, no observed ADC clipping, successful retune/PPM/audio start, and stop/reconnect. This verifies the hardware/data/audio path; intelligibility depends on the selected station and received signal. The stereo path is separately verified with generated multiplex IQ through the actual WASM and browser audio output: left approximately 1002 Hz and right approximately 1998 Hz (FFT bin resolution), with over 25 dB channel separation. Native tests also cover arbitrary pilot phase, ±2 Hz pilot error, absent/lost pilots, noise rejection, and mono fallback. Live-station stereo separation has not been measured.

## Local transcription

Local voice transcription uses an additional, lazy whisper.cpp SIMD WASM engine
with a separate inference worker, real single-thread fallback, optional Silero
VAD, user-managed offline models, and bounded per-receiver transmission history.
It is disabled by default and continues when playback is muted. See
[transcription setup, build, privacy and validation](docs/transcription.md).
Model weights are downloaded only when requested and are not bundled.

`npm run build:whisper` rebuilds the single-thread, pthread and WebGPU engines.
`npm run test:whisper-artifacts` checks artifact/source hashes.
`npm run test:browser:transcription` explicitly downloads real validation models
and tests the browser inference/radio path. After `npm run build`,
`npm run test:browser:transcription-offline` tests cold offline inference in the
production app. Set `SPEECH_BENCHMARK=1` for model/thread/duration comparisons.

## Rebuild WASM

DMR ships a separate Go WASM artifact and its matching runtime. Run `npm run build:dmr` with Go 1.26.8 and see the [DMR build notes](docs/dmr.md#building-and-testing). The Rust build supplies the shared channelizer and AMBE+2 vocoder.

Install Rust, the `wasm32-unknown-unknown` target, and `wasm-bindgen-cli` **0.2.130**, then:

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
npm run build:wasm
npm run test:wasm
```

The generated JS, declarations, and `.wasm` for each decoder and `dsp_core` in `src/wasm/` belong together and should be versioned together. Changes to Rust require rebuilding before browser tests/builds. Third-party notices and runtime license files are in `public/licenses/`.
