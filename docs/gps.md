# GPS L1 C/A and L2C receiver

Select **GPS · L1 C/A & L2C GNSS** under **Decode as**. Choose **GPS signal**,
then start reception or open **Replay GPS IQ** in the GPS panel.

| Signal | Carrier | Ranging codes | Navigation | Restart |
| --- | --- | --- | --- | --- |
| L1 C/A | 1575.420 MHz | C/A every 1 ms | LNAV, word parity | Live L1 can reuse validated L1 orbits |
| [L2C](gps-l2c.md) | 1227.600 MHz | CM every 20 ms and CL every 1.5 s | CNAV, convolutional coding and CRC-24Q | Live L2C can reuse validated L2C orbits |

Both modes use the same Rust/WASM receiver and position solver. Each can
produce a standalone fix with at least four usable satellites. Switching bands
retunes the SDR and restarts tracking, navigation and the sample-clock epoch.
Acquisition preferences are saved separately. New profiles allow **16** channels.
An older profile may still have eight selected. Change **Advanced acquisition →
Maximum tracking channels** and save GPS settings to raise that limit.
These are single-band fixes. The app never requests browser geolocation or
remote ephemeris.

If several satellites drop together, open **Tracking loss diagnostics** in
the GPS panel. Leave reception running for reacquisition and **Export latest
loss JSON** before the next event or receiver restart. See the
[field investigation and collection guide](gps-tracking-loss.md).

## Hardware and recordings

The NESDR SMArt V5 can tune either band at 2.4 MSPS. Use an antenna rated
for the selected band with clear sky view and suitable filtering and gain.
Spectrum leaves antenna power off. Do not assume this receiver powers an active
GPS antenna: use a suitable external bias tee/power supply if the antenna needs
one. Watch ADC clipping and avoid excess gain. A GPS satellite normally does
**not** make a visible narrow peak above the ordinary spectrum's noise floor.

GPS replay accepts CU8, signed 16-bit little-endian complex samples and float32
little-endian complex samples at **2.046–8 MSPS**. The selected 2.046 MHz band must be
inside the captured band. Selecting GPS cannot recover bandwidth absent from a
narrow remote stream; upsampling that stream does not qualify it. A receiver's
actual supported rates/tuning bounds still apply to live capture.

SigMF imports use the nominal sample rate, center, datatype and capture date.
The original metadata (including gain/hardware fields) and fractional timestamp
string are retained in the GPS observation export. Supported datatypes are
`cu8`, `ci16_le`, legacy `ci16` (interpreted as little-endian), and `cf32_le`.
Retuned/multiple-capture files and incomplete samples are rejected. Without
metadata, select the raw format and nominal rate explicitly. Rates need not be
integer multiples of the 1.023 Mchip/s code rate.

The [Zenodo capture supplied by the user](https://zenodo.org/records/6394603)
is Daniel Estévez's **15 seconds of real GPS L1 RF**, USRP B205mini, 4 MSPS,
signed 16-bit I/Q. Use `.sigmf-data` plus `.sigmf-meta`. Its `.hdr` is detached
GNU Radio metadata for the data stream; it is not another sample format and is
not needed for SigMF replay. CU8 instead contains one unsigned byte for I and
one for Q; renaming the signed-16 recording to `.cu8` would misinterpret it.

## L1 C/A signal processing

- **Codes:** cached G1/G2 C/A sequences for GPS PRNs 1–32. No SBAS, QZSS,
  Galileo, GLONASS, L2/L5 or encrypted-code support.
- **Acquisition:** FFT parallel code-phase correlation using RustFFT. Exact
  1 ms cyclic FFT lengths (2400 points at 2.4 MSPS, 4000 at 4 MSPS) support
  fractional samples/chip. For nominal rates not divisible by 1000, a bounded
  linear interpolation puts just the acquisition window on an exact 1 ms
  grid; tracking runs on the original nominal sample clock.
- **Search:** all/selected PRNs, ±carrier search, fixed oscillator bias,
  125/250/500 Hz spacing, 1/2 ms coherent integration and 4–64 noncoherent
  integrations. A gamma-tail/Bonferroni noise-model threshold accounts for
  PRNs, code cells and Doppler cells. An independent fresh dwell and a
  peak/secondary test verify each candidate before carrier/code pull-in.
  The false-alarm setting is a Gaussian-noise model target per search, not
  a guarantee under interference or across indefinitely repeated searches.
- **Tracking:** independent carrier NCO, FLL-assisted Costas PLL, carrier-aided
  early/prompt/late DLL, C/N₀ estimation, lock tests and reacquisition. Full
  code epochs and fractional sample-boundary timestamps survive arbitrary
  IQ block boundaries. A sample index mismatch invalidates tracking, navigation,
  cached ephemeris, clock origin and any position fix. The indices count
  delivered samples. A gap before delivery can leave stream resets at zero.
- **Navigation:** measured 20 ms bit-edge synchronization, 50 bps LNAV,
  carrier sign ambiguity, preamble/word inversion, all ten word parity checks,
  consecutive subframe timing, HOW TOW, week/health, issue-matched subframes
  1–3 ephemeris and subframe 4/page 18 ionosphere/UTC parameters. Raw received
  bits, transmitted words and uncomplemented data words retain sample/epoch
  timestamps. Almanac pages are preserved raw but not interpreted in this
  version; no assistance data are downloaded.
- **Position:** parity-validated HOW plus the tracked, unwrapped code-epoch
  count resolve the repeating 1 ms code ambiguity. At a common input sample,
  at least four satellites with healthy, fresh ephemeris supply transmit times.
  A common RF-derived nominal receive-time origin forms pseudoranges. Weighted
  ECEF/clock least squares applies broadcast clock/TGD/relativity, Earth rotation,
  standard-atmosphere troposphere, and Klobuchar ionosphere when broadcast
  parameters are available. Residual, horizon, geometry, health and expiry
  checks can withhold a fix or reject inconsistent observations.

The initial receive-clock origin is arbitrary and common to all satellites;
least squares solves its bias. It then advances on the nominal sample clock,
so changes in the reported bias reflect sample-clock drift. This is not a
measurement of the browser's wall-clock offset or a calibrated USB timestamp.
Code phase alone is never treated as absolute range. Satellite transmit times,
sample/epoch tags, the clock origin, raw navigation and solution observations
are exported for reproducibility.

The recording date (or host date for live reception) resolves the **1024-week
era**. Without it, GPS week remains modulo 1024 and absolute UTC is withheld.
Position and time-of-week still come from RF. UTC is shown only with valid
broadcast UTC/leap parameters and a resolved era; ambiguous leap transitions
are withheld. A cold start needs enough continuous reception to collect complete
ephemeris for four usable satellites, commonly **30 seconds or more**. UTC
parameters may take much longer. A short recording can acquire and decode NAV
without being long enough for positioning.

## Faster live restarts

Spectrum saves the most recent healthy broadcast ephemeris per satellite in
two separate `localStorage` entries. Clear both keys for a full cold start.

| Signal | Key | Saved pages per PRN |
| --- | --- | --- |
| L1 C/A | `spectrum-gps-ephemeris-l1-v2` | LNAV subframes 1, 2 and 3 |
| L2C | `spectrum-gps-ephemeris-l2c-v2` | CNAV MT10, MT11, MT30 and an optional newer MT31–37 clock |

A 300-bit page takes exactly **75 hexadecimal characters**, including leading
zeros and all parity or CRC bits. Existing L1 bit strings in
`spectrum-gps-ephemeris-v1` migrate on the next live L1 start. The browser
deletes the old key only after saving the new entry. Navigation diagnostics
and exported raw messages keep their original bit strings.

At startup the receiver validates each page again. L1 checks word parity and
matching issue numbers. L2C checks CRC-24Q, transmitting PRN, page types,
orbit and clock epochs, prediction time and inter-signal corrections. Both
check health and alert flags. The device clock checks the absolute GPS week
and age of every page, including across week boundaries. Pages expire after
two hours. The reference-time window is ±2 hours for L1 and ±90 minutes for
L2C. Invalid entries are discarded. An incorrect device clock or blocked
storage can cause a cold start.

At live startup, GPS searches the selected PRNs in three groups, preserving
your order within each group.

1. Satellites with a valid ephemeris on the selected band.
2. Satellites with a valid ephemeris only on the other band (PRNs 1–32).
3. All remaining selected satellites.

The runtime line lists the priority PRNs in search order. A satellite seen
on both bands appears once. Only the selected band contributes to the
restored orbit count and the **Cached** label in the satellite table.
The other band supplies a search hint only. It cannot supply timing or
orbital data for a position fix, and reception on one band does not guarantee
reception on the other. A cached orbit alone cannot produce a fix.
Every satellite still needs verified acquisition, tracking and a fresh
parity-valid LNAV subframe or CRC-valid CNAV message for transmit time.
Conflicting live health, issue or clock data invalidate the saved orbit.
Fresh complete sets replace previous entries.

The cache contains no receiver coordinates, sample timeline, clock estimate,
IQ or tracking state. Generated receivers, tests and file replay bypass both
caches. The [L2C guide](gps-l2c.md) describes how to reproduce the restart
comparison using a recording in an isolated test.

## UI and processing limits

The panel shows acquisition progress, measured correlation/thresholds, tracked
PRNs, carrier/code errors, C/N₀, lock duration, bit/subframe status, GPS week/TOW,
health and ephemeris availability. **No position fix** includes the reason. A
valid solution adds coordinates, ellipsoidal height, clock bias, DOP, range
residuals, modelled horizontal sigma and an ephemeris-derived sky plot of the
satellites actually used. Predictions are never presented as RF detections.

**Copy coordinates** copies the displayed latitude and longitude in signed
decimal degrees, separated by a comma. If clipboard access is unavailable,
the same pair is selectable for manual copying.

**Show map** loads OpenStreetMap tiles for the visible area over the network.
The shaded circle uses the receiver's modelled horizontal σ as its radius in
metres. This is the square root of the summed east and north variances. It
doesn't imply a fixed probability that the true position falls inside the circle.
The pin and circle move together over 450 ms between fixes. Reduced-motion
mode shows each fix immediately. Readings, copied coordinates and exports
always use the latest solution. Dragging pauses following and **Recenter**
resumes it. Replay shows the position in the recording. If the decoder loses
its fix, the marker disappears and copying is disabled. A stopped session
labels its last fix. Decoding and copying work offline.

GPS has its own lazy WASM engine. Browsers supporting WebAssembly SIMD load
`gps_simd` (RustFFT SIMD kernels); other browsers use portable `gps`. If the
accelerated engine cannot load, the receiver falls back to the portable engine.
The GPS decoder worker compiles the selected binary once. The acquisition
worker receives the compiled module and creates its own WASM instance and
memory. Generated RF uses the decoder instance. Both binaries and the worker
scripts are available offline.

### Optional GPU acquisition

The [receiver acceleration setting](acceleration.md) applies independently
to L1 and L2C. The search worker shares forward transforms for fractional
Doppler offsets, then shifts whole bins and computes batches of exact-length
inverse transforms on WebGPU. At 2.4 MSPS the lengths are 2,400 for L1 and
96,000 for L2C. Unsupported factorizations use RustFFT. The receiver commits
only complete batches. If readback fails, the worker retries those cells on
CPU. Independent verification, live tracking and deterministic replay remain
in WASM.

### Live acquisition and tracking

- **Tracking** stays on the decoder worker. Every delivered input sample goes
  through the active channels in order. This worker also owns the mixer,
  PRN selection, eligibility checks, navigation and positioning.
- **Acquisition** runs in a dedicated worker. At the start of a search, the
  decoder transfers one mixed, resampled dwell. The acquisition worker keeps
  it across Doppler steps. The tracker issues at most one outstanding request
  and never waits for a reply. Each request runs up to the selected cell limit,
  checking elapsed time between cells against the lesser of 12 ms and half a
  block. If the worker is busy, the next block goes through tracking as usual.
- **Verification** uses a fresh, nonoverlapping dwell. Every result is tied to
  the original RF sample index and PRN. A new channel starts at that boundary
  and processes the intervening samples from a bounded history of mixed IQ.
  Results over 131,072 samples late (54.6 ms at 2.4 MSPS) require another
  verification. A stream reset cancels the pending scan.
- **Fallback** uses the previous single-worker scheduler if the acquisition
  worker cannot start, fails or stops replying for five seconds. It budgets
  up to 6 ms within 35% of each block after ingestion and tracking. The GPS
  panel identifies the active mode and any fallback reason. Replay keeps
  its fixed, inline cell count for reproducible RF results.

Combined DSP time adds the work of both workers, which can overlap. Capture
duration measures the path that must keep up with incoming IQ. When reading a
diagnostic export, worker acquisition time is attached to the block that
consumed the reply. Its separate start timestamp may precede that block.
The worker snapshot is independent of the original recording and spectrum IQ.

Tracking accumulates float32 correlations and uses double precision for the
loops, sample timing and positioning. The receiver retains the larger of
the dwell with interpolation margin or two full live blocks. Status updates
are limited to twice per second. There are at most 16 tracking channels, one search result per selected
PRN and 64 retained navigation messages. Higher sensitivity, wider
searches, higher rates and more channels increase CPU use.

### Interpreting a low L1 satellite count

For the tested NESDR and powered antenna, try automatic gain, 1 ms coherent
integration, 32 noncoherent dwells, ±10 kHz at 500 Hz steps and four cells per
block. Allow several complete search cycles. For weaker signals try 2 ms with
250 Hz steps, keeping an eye on lock duration and valid subframes. A brief
detection does not establish that a satellite can contribute to a fix.
Higher input power alone does not guarantee better correlation. Compare
receivers on the same IQ and settings to separate software changes from
changes in RF conditions.

On 22 December the previous and instrumented single-worker decoders both
reached four confirmed channels on the same 60 s WebUSB recording and seven
on the first 90 s of the previous day's recording (32 dwells). The separated
search API with one block of simulated reply latency reached five and seven
respectively over the first minute. The search schedule changes which noisy
dwells are examined. Counts can differ without a change in sensitivity.

On the actual NESDR, consecutive one-minute manual 25 dB and automatic gain
runs each reached four. A later live run with dedicated acquisition and the
1 ms settings above reached six, decoded 53 valid subframes and reported a
standalone fix from 92.9 s through the end at 106.4 s. There were three
channel losses and zero index resets. A separate 2 ms run also reached six
but produced no fix. These sessions had different reception conditions.
They do not establish the cause of the day-to-day change or validate phone
performance. Multipath and interference can affect absolute accuracy.
Velocity, differential corrections and calibrated hardware timestamps are
not implemented.

## Reproducible validation

```sh
npm run test:gps                    # Actual WASM, generated noisy CU8 RF
node scripts/check-gps-search.mjs   # Delayed results, expiry, reset and fallback
npm run test:browser:gps            # Requires dev server; generated RF UI
npm run test:gps-performance        # Acquisition and ingestion benchmark, scalar vs SIMD
npm run test:browser:gps-performance # Independently paced live 2.4 MSPS; slowed worker calls
node scripts/fetch-gps-fixture.mjs  # Optional 240 MB real recording, verified MD5
bash scripts/generate-gps-fixture.sh # Optional independent RF simulator + 575 MB IQ

GPS_CAPTURE="$PWD/artifacts/gps/zenodo-6394603/GPS-L1-2022-03-27.sigmf-data" \
GPS_SIM_CAPTURE="$PWD/artifacts/gps/generated-position.cs16" npm run test:gps

# The same optional variables also enable full browser replay checks:
GPS_CAPTURE="$PWD/artifacts/gps/zenodo-6394603/GPS-L1-2022-03-27.sigmf-data" \
GPS_SIM_CAPTURE="$PWD/artifacts/gps/generated-position.cs16" npm run test:browser:gps
```

For an acquisition/tracking comparison, preserve the previous `gps.js` and
`gps_bg.wasm` together in a directory and set `GPS_BASELINE_DIR` when running
`test:gps-performance`. Add `GPS_SIM_CAPTURE` for the 12-channel tracking case.
The live performance check injects independently paced virtual USB noise into
the actual capture and decoder workers, multiplies native call time by 12 by
default, and verifies continuous processing, acquisition progress and zero gaps.
It separately simulates failure of the accelerated download and failure to
create a nested worker. Both fallbacks must continue to search and track input.
For a before/after overload reproduction, supply `GPS_BASELINE_DIR` and
`GPS_BASELINE_REV` matching those saved artifacts. This simulates CPU pressure;
it is not a benchmark of a physical phone.

On the development host, compared with revision `18de253` at 2.4 MSPS, identical
four-cell acquisition batches averaged 2.61 ms before and 1.56 ms with SIMD
(40% less time). Untracked input ingestion fell from 0.283 to 0.126 ms per
65,536-sample block. Twelve-channel tracking averaged 5.08 ms before and 4.62 ms
after. These timings vary by CPU/browser. With the 12× native-cost multiplier,
the old live pipeline overloaded; both new engines processed 12 seconds of
continuous 2.4 MSPS input with zero reported gaps and ongoing acquisition.

Native L1 tests (`npm run test:wasm`) verify official first-chip vectors, an
independent full-code construction, code correlation/uniqueness, independently
encoded parity/error vectors, week rollover and coordinate/rotation checks.
The optional environment variables above also enable the native RF tests.
The small built-in RF fixture has PRN 1, unknown phase/delay, +1250 Hz carrier,
noise, a 0.25 ppm code-clock mismatch, irregular buffer boundaries and a 2-second
outage. Tests require tracking/reacquisition, input ownership, discontinuity
reset and noise-only rejection. Its PRBS bits intentionally contain **no** valid
navigation message; it must never produce a position fix.

Results from this implementation:

- Zenodo: all seven independently published PRNs **2, 11, 12, 22, 25, 31, 32**,
  fourteen parity-valid subframes, decoded week 2203; no fabricated cold-start
  ephemeris or position from the short capture. Compare the author's
  [independent analysis](https://destevez.net/2022/03/timing-sdr-recordings-with-gps/).
- Independent [GPS-SDR-SIM](https://github.com/osqzss/gps-sdr-sim), pinned commit
  `28ca29a6719475195e3aabd5930c4ed02d67190f`, January 1, 2022 broadcast ephemeris,
  nominal 60-second RF file (59.9 s emitted), 2.4 MSPS CS16, true location
  45° N, 93° W, 300 m. Actual WASM recovers **45.00000433°, −92.99999990°,
  280.0 m**, GPS week 2190/TOW 518459.900000059, 3.7 m residual RMS. This is
  an end-to-end RF test, not direct injection of ephemeris/pseudoranges into
  the receiver. This simulator includes ionospheric delay but omits troposphere;
  the receiver applies a standard troposphere model. That modelling difference
  contributes to the approximately 20 m height error.
- With `GPS_SIM_CAPTURE` set, `npm run test:gps` also restarts the same RF file
  using the saved navigation bits and the fixture date. In this controlled test,
  the first fix took 36.5 seconds of RF from a cold start and 12.5 seconds
  after restoring 11 orbits. Actual time depends on the available satellites
  and reception quality.

RF fixtures and validation reports live in ignored `artifacts/gps/`; they are
not included in the production app or offline cache. The real dataset is
CC BY 4.0, Daniel Estévez. GPS-SDR-SIM is MIT and is a test tool only.

Primary references: [IS-GPS-200N](https://www.gps.gov/sites/default/files/2025-07/IS-GPS-200N.pdf)
(C/A tables, LNAV parity, broadcast clock/orbit/time models),
[GNSS-SDR acquisition](https://gnss-sdr.org/docs/sp-blocks/acquisition/) and
[tracking](https://gnss-sdr.org/docs/sp-blocks/tracking/), and
[RustFFT](https://docs.rs/rustfft/6.4.1/rustfft/).
