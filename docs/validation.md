# Validation and field work

Keep three kinds of evidence separate: generated RF exercises the full software
path, recorded real RF establishes recovery from those particular recordings,
and user-confirmed live reception establishes an actual receiver/antenna/browser
path. Desktop CPU throttling does not reproduce Pixel 5 hardware or thermals.

| Area | Established evidence | Remaining field work |
| --- | --- | --- |
| WFM / AM audio | User-confirmed live audio; native/WASM and browser audio regression fixtures | Sustained WFM performance and thermals on the actual Pixel 5 |
| Local speech transcription | Actual browser Whisper inference with all six English model variants; public human speech, weak/noisy PCM, generated NFM IQ through the real demodulator, muted playback, shared workers, offline cold start/history, desktop/mobile controls | Actual over-the-air/P25 Trunking speech accuracy, sustained multi-receiver throughput, and Pixel 5 CPU/memory/thermals |
| RDS/RBDS | Generated 57 kHz RF, station text/clock and mono/stereo browser regression | Confirm station metadata from live RF |
| NFM | User-confirmed reception and improved Pixel 5 operation; generated multichannel scanning, squelch, CTCSS/DCS and audible output | Additional devices, interference and long-running scanning |
| P25 Trunking Phase I | User-confirmed live Minnesota ARMER control and voice, including Fieldglass parity recovery | Other sites/receivers; Phase I CQPSK/LSM requires a separate implementation |
| P25 Trunking Phase II | Generated two-slot H-DQPSK, FEC/voice and browser audio | Actual two-slot radio speech recording or live reception |
| P25 Trunking control failover | Generated C4FM carrier change through real read queue/workers; recording pause, recovery, policy retention and disable/stop | Actual site's primary/alternate transition |
| OOK/ASK | User-confirmed ceiling-fan remote decoding; pulse/bit inspection and replayed saved fixture checks | Further protocols and weak/noisy captures |
| rtl_433 | User-confirmed SimpliSafe Gen 3 detection; generated OOK/FSK and known private CRC-valid recording | Other device families; encrypted fields remain opaque and CMAC is not verified |
| WWV | NIST vectors and generated AM/100 Hz time code with confirmed frame dates | Suitable antenna and over-the-air time-code reception |
| EAS/SAME | Generated RF/audio, WAV input vectors, alert/EOM/tone and browser regression | Over-the-air SAME alert or weekly test; NOAA voice reception alone does not confirm SAME |
| Meteor-M | Public and user-supplied real recordings recover imagery; reference pixel comparisons and generated live-rate transport tests | Fresh live pass with Doppler/bias enabled; interleaved 80k remains experimental |
| GPS | Real IQ and simulated positions, user-reported standalone fixes with a powered active antenna, scalar/SIMD continuity tests, [desktop WebUSB tracking comparison](gps-tracking-loss.md) and a [live fix with dedicated acquisition](gps.md#live-acquisition-and-tracking) | Long-duration fixes, long stalls, Pixel 5 tracking and thermals with the powered antenna |
| AIS | Public real IQ plus independent message vectors, generated dual-channel GMSK, map/replay and sustained processing | Local maritime RF and actual mobile hardware |
| ADS-B | Generated RF/independent message vectors, position/message logic, maps and continuously paced 2.4 MSPS software input | Local aircraft RF, antenna and actual phone thermals |
| SoapySDR bridge | Mocked native RX lifecycle, real local WebSocket sessions, CU8 NFM audio and CS16/CF32 capture/recording checks | Individual physical receivers/drivers and high-rate USB/network throughput |
| HackRF direct USB | Protocol and simulated browser checks, including rate control and conversion | Physical One/Pro; extended-precision FPGA modes remain separate work |
| SpyServer | Generated server through actual Go relay, audio, retuning, HF limits and gain indexes; historical supplied-server connection checks | Current remote availability and signal quality vary; no perpetual availability claim |
| IQ recording/replay | User-supplied RF captures recovered; generated folder/download, metadata, ownership and per-format byte comparisons | Device-specific continuity/throughput; host timestamps are not hardware calibration |

## Software quality gates

`npm run check:standards` checks for matching tests in `src/`, `backend/` and
`wasm/dmr/`. It uses the TypeScript syntax tree to skip type-only modules and
check the component name, props type and block-bodied arrow in each component
file. The app entry point is tested separately from component conventions.
Test helpers, fixtures and generated bindings are outside the pairing check.
Reviewers still need to check the assertions and the design of each extraction.

`npm run typecheck` checks strict TypeScript, including indexed reads and
optional properties. `npm run lint` enforces the 250-line TSX and 400-line TS
limits alongside type-aware, security and formatting rules. The smaller file,
function and nesting targets in [AGENTS.md](../AGENTS.md) guide code review.

`npm run test:release` starts with the standards check and lint. It runs frontend,
Go API, DMR and bridge protocol/conversion tests, Go vet, the Go decoder in a
Node WASM runtime, shipped WASM regressions, strict TypeScript/production build, decoder loading and
disposal, responsive layout, OPFS recording and replay, notebook migration,
shared attachments, portable backups, P25 Trunking failover, CS16/CF32 and legacy
CU8 bridge/browser checks, and offline installation/update behavior. It launches
only generated local sources and owns its temporary servers. Install Go 1.26.8+,
Playwright Chromium and `bridge/requirements.txt`. `CHROME_PATH` and `PYTHON` can select
existing installations. No USB hardware, RadioReference credentials, private RF
or internet TLE lookup is needed by these fixtures.

Run these checks locally before pushing. GitHub Actions publishes without
running tests. Check Actions and Flux separately to verify deployment.

`npm run test:wasm` includes native Rust tests. Public and private RF regressions
remain explicit commands in the decoder guides. Optional fixtures are reported
as skipped when absent.

### Standards refactor verification, December 2026

The local run checked 406 frontend module/test pairs, 12 Go pairs and 176 React
components. All 764 Vitest tests passed across 416 files with the optional
METEOR recordings enabled. Native Rust tests passed with one benchmark
excluded. The Go server, Go DMR decoder, bridge and shipped WASM checks passed.

| Area | Regression checks |
| --- | --- |
| UI and receiver | Checked widths from 320 to 1440 px, including 580 and 581 px. Folding panels preserved settings and audio. A simulated receiver found both prompted signals and restored tuning after cancellation and disconnect. |
| Storage and scheduling | Tested notebook migration and restore, OPFS attachments, IQ replay, scheduled audio, one-time IQ and an IndexedDB open completing after unmount. The production Go server delivered offline audio without caching API responses. |
| Decoder events | Checked P25 control lock, radio aliases, XML round trip and audio. DMR exercised voice, packets, position fixes and Capacity Plus following. GPS exercised L1/L2C switching, acquisition and replay. |
| Acceleration | Chrome with hardware WebGPU matched CPU DMR audio across 156 clips. The largest WFM multiplex bin difference was under 0.00008 dB. Whisper recovered from a simulated GPU worker failure on CPU and ran offline with cached models. |

These checks used simulated receivers, generated signals and stored fixtures.
They did not exercise a live USB receiver or measure phone thermals.

## Next input needed

The current software-hardening slices are complete in [the roadmap](roadmap.md).
The next field-driven change needs a physical receiver test result or a
representative recording. For GPS on Pixel 5, capture the decoder's observation
export and note the source/rate, selected engine, acquisition progress, tracking
count, processing percentage, backlog, spectrum visibility and whether the phone
was warm. A successful desktop replay cannot answer those device-specific points.

The initial Pixel 5 report establishes only that no disconnect was observed in
that run. Its duration was not supplied and there was no satellite acquisition.
The passive-antenna result does not isolate RF sensitivity, configuration or
decoder behavior. The user is awaiting a bias tee; that supplies DC power to an
active antenna or LNA and adds no gain to a passive antenna by itself.

For P25 simulcast/Phase II or a fresh Meteor pass, retain raw IQ with SigMF and
the tuning/antenna context. New larger decoder projects should be selected with
representative RF fixtures and explicit acceptance criteria before implementation.
