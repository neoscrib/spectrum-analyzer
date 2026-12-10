# GPS L1 C/A receiver

Select **GPS · L1 C/A GNSS** under Decode as. Start normal receiver capture at
1575.420 MHz, or open **Replay GPS IQ** in the GPS panel. This is a receiver
implemented in Rust/WASM, processing the app's original complex samples in the
existing decoder worker. It never requests browser geolocation or a remote fix,
ephemeris, or orbit service.

## Hardware and recordings

The NESDR SMArt V5 can tune L1 and provide the supported 2.4 MSPS stream. Use a
GPS L1 antenna with clear sky view and suitable RF filtering/amplification.
Spectrum leaves antenna power off. Do not assume this receiver powers an active
GPS antenna: use a suitable external bias tee/power supply if the antenna needs
one. Watch ADC clipping and avoid excess gain. A GPS satellite normally does
**not** make a visible narrow peak above the ordinary spectrum's noise floor.

GPS replay accepts CU8, signed 16-bit little-endian complex samples and float32
little-endian complex samples at **2.046–8 MSPS**. The whole L1 main lobe must be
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

## Signal processing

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
  IQ block boundaries. Sample discontinuities invalidate tracking, navigation,
  cached ephemeris, clock origin and any position fix.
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
era only**. Without it, GPS week remains modulo 1024 and absolute UTC is withheld.
Position and time-of-week still come from RF. UTC is shown only with valid
broadcast UTC/leap parameters and a resolved era; ambiguous leap transitions
are withheld. A cold start needs enough continuous reception to collect complete
ephemeris for four usable satellites, commonly **30 seconds or more**. UTC
parameters may take much longer. A short recording can acquire and decode NAV
without being long enough for positioning.

## UI and processing limits

The panel shows acquisition progress, measured correlation/thresholds, tracked
PRNs, carrier/code errors, C/N₀, lock duration, bit/subframe status, GPS week/TOW,
health and ephemeris availability. **No position fix** includes the reason. A
valid solution adds coordinates, ellipsoidal height, clock bias, DOP, range
residuals, modelled horizontal sigma and an ephemeris-derived sky plot of the
satellites actually used. Predictions are never presented as RF detections.

GPS has its own lazy WASM engine. Browsers supporting WebAssembly SIMD load
`gps_simd` (RustFFT SIMD kernels); other browsers use portable `gps`. If the
accelerated engine cannot load, the receiver falls back to the portable engine.
The receiver and generated test source share the chosen module. Both binaries
are cached for offline use, but only the selected engine is initialized.

Live acquisition uses a measured CPU budget: at most 6 ms per incoming block,
within 35% of that block's RF duration after subtracting ingestion/tracking time.
An expensive Doppler cell creates time debt, reducing subsequent search work.
The advanced work setting is an upper limit, not a guaranteed number of cells.
Tracking processes every input sample; recording and the overload guard are
unchanged. On slower devices acquisition takes longer, without reducing the
configured RF integration or sensitivity. Replay uses its configured cell limit
for reproducible processing, independent of wall time. The panel shows which
engine is active and whether acquisition is CPU-paced.

Full-rate ingestion bypasses the mixer at the normal L1 center, retains only the
needed acquisition window, and avoids interpolation when the FFT grid matches
the input rate. Tracking accumulates the float32 IQ correlations in float32;
carrier/code loops, sample timing and positioning retain double precision.
Status updates are limited to twice per second. Latest-window retention is
bounded, with at most 16 tracking channels, 32 search results and 64 raw navigation
subframes. Higher sensitivity, wider searches, higher sample rates and more
channels increase CPU use. Hiding the ordinary spectrum also saves CPU. The user
reported an initial Pixel 5 run without a disconnect after the performance update,
but no satellites were acquired with a passive antenna. Test duration and detailed
diagnostics were not supplied. A bias tee has been ordered; powered active-antenna
or LNA reception and sustained tracking remain unverified. A bias tee supplies DC
power and does not amplify a passive antenna by itself. This result does not
isolate the cause of acquisition failure. This is not a timing/navigation-grade
receiver; the uncertainty model excludes unmodelled multipath/interference.
Velocity, RTK/differential corrections and calibrated hardware timestamps are
not implemented. No real NESDR/GPS antenna reception has been validated yet.

## Reproducible validation

```sh
npm run test:gps                    # Actual WASM, generated noisy CU8 RF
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
It also forces an accelerated-download failure to exercise the scalar fallback.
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

Native tests (`npm run test:wasm`) verify official first-chip vectors, an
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

RF fixtures and validation reports live in ignored `artifacts/gps/`; they are
not included in the production app or offline cache. The real dataset is
CC BY 4.0, Daniel Estévez. GPS-SDR-SIM is MIT and is a test tool only.

Primary references: [IS-GPS-200N](https://www.gps.gov/sites/default/files/2025-07/IS-GPS-200N.pdf)
(C/A tables, LNAV parity, broadcast clock/orbit/time models),
[GNSS-SDR acquisition](https://gnss-sdr.org/docs/sp-blocks/acquisition/) and
[tracking](https://gnss-sdr.org/docs/sp-blocks/tracking/), and
[RustFFT](https://docs.rs/rustfft/6.4.1/rustfft/).
