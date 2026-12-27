# Standalone GPS L2C

## First reception

1. Choose **GPS · L1 C/A & L2C GNSS** under **Decode as**. Select **GPS L2C**
   under **GPS signal**. The capture center and channel move to **1227.600 MHz**.
   Stop replay before switching. The receiver clears its old solution on a band change.
2. Start with **2.4 MSPS** and a clear view of the sky. Use an L2-capable
   antenna. The tested Antcom 2G1215A-XNS-3 used its external bias tee through
   the existing RG6 feed. Spectrum leaves SDR antenna power off. The NESDR
   SMArt V5 worked at 38.6 dB gain in this setup. Check clipping on your own setup.
3. Leave **PRNs** at `all` for GPS 1–32. The initial search is ±5 kHz in 25 Hz
   steps with one 20 ms coherent dwell. Allow several passes and a few minutes
   of continuous reception. **Balanced** and **Weak signals** combine two or
   four dwells. For finer Doppler resolution choose 12.5 Hz. Both changes take
   more processing. A receiver frequency error outside the search span may
   require **Search frequency bias** or a wider span.
4. Look for **CM state** progressing from search through pull-in to tracking.
   The **CL pilot** column shows the current 20 ms interval within its 75-interval
   cycle. **CNAV sync** requires a validated message. The message count can
   grow while the receiver waits for matching clock, orbit or delay information.
   Open **Acquisition correlation evidence** to check why a peak was rejected.
5. At least four usable satellites are required. The [shared GPS panel](gps.md)
   displays position, sky plot, modelled horizontal uncertainty, DOP, range
   residuals and an optional map. RMS measures fit among the observations.
   Multipath and common errors can shift all the ranges together.

**Maximum tracking channels** defaults to 16. Reduce this or **Maximum acquisition
work per block** under **Advanced acquisition** on slower devices. The default
L2 budget is eight cells. A stronger signal cannot make a satellite transmit L2C
if it lacks that service. Satellites available on L1 and L2 can differ.

## Receiver and data path

The existing GPS receiver chooses one signal per session. A single-tuner SDR
receives one band at a time. A switch creates a fresh sample timeline and
receiver. Live L2C can restore [recent L2C orbits](gps.md#faster-live-restarts)
and still requires fresh CNAV timing. A valid L1 orbit can move a PRN up the
L2C search order. File replay starts cold. No L1 data,
browser location, orbit downloads or sequential dual-frequency correction
enter the solution.

- **Codes.** A 27-bit shift register starts from each component's PRN-specific
  state. CM has 10,230 chips over 20 ms and CL has 767,250 over 1.5 seconds.
  Each component runs at 511.5 kchips/s. Even slots starting at zero carry
  CM and odd slots carry CL at a combined 1.023 MHz. CM phase and delay in
  the receiver count those slots, modulo 20,460. The generator covers
  assignments 1–63 and 159–210. The extra assignments support correlation
  and tracking only. The GPS CNAV PRN field has six bits.
- **Search.** The dedicated acquisition worker uses a linear FFT correlation
  with a CM replica whose CL slots and second half are zero. A 40 ms window
  contains a complete 20 ms symbol at every possible offset, even if adjacent
  symbols have opposite signs. Each extra dwell adds 20 ms. FFT plans, scratch
  space and the reference spectrum are reused. Integer frequency shifts reuse
  the input transform. A second fractional grid supplies 12.5 Hz spacing.
  Peaks must exceed the noise-model threshold and the secondary peak outside
  the guard region. An independent dwell checks predicted code delay and
  Doppler before admitting a channel. Correlation magnitudes, thresholds,
  timing and confirmation are available in the UI and JSON.
- **Tracking.** The existing channel advances a fractional code and carrier
  phase for every sample. CM early/prompt/late correlations drive the DLL.
  The FLL-assisted Costas loop uses CM and adds the data-free pilot when
  aligned. The tracker generates CL once per channel and tests 75 possible
  offsets over three epochs. A weak or inconsistent pilot returns to search.
  C/N₀, carrier and DLL checks govern confirmation and loss of lock. Dropped
  channels get acquisition priority. A sample-index jump clears timing,
  navigation, channel state and position.
- **Navigation.** CM delivers 50 soft symbols/s. A continuous rate-1/2,
  constraint-length-7 Viterbi decoder tests both symbol pair alignments and
  both message polarities. A 300-bit message spans 12 seconds. The decoder
  retains the first symbol's fractional sample time through traceback. It
  checks preamble, transmitting PRN, CRC-24Q, six-second TOW counts, week
  continuity and elapsed epochs. It expires timing after four message
  periods from the start of the last valid message.
- **Position.** MT10 supplies week, health and orbit data. MT11 completes the
  orbit. MT30–37 carry clock parameters. MT30 also supplies TGD, the L2C
  inter-signal correction and ionosphere parameters. MT33 supplies UTC and
  leap-second parameters. Unknown payloads remain available as bits.
  The receiver requires matching orbit and clock reference times, prediction
  time, valid accuracy indicators, healthy L2 and usable MT30 corrections.
  It conservatively limits orbit age to ±5,400 s about the reference epoch.
  The shared solver uses transmit time plus fractional CM phase, orbital
  rates, satellite clock and relativity, −TGD + ISC-L2C, Earth rotation and
  troposphere. It scales broadcast Klobuchar delay by (1575.42/1227.60)².
  Missing UTC data leaves UTC unavailable.

## Replay and exports

Select the correct band, then open **Replay GPS IQ**. Load raw CU8, CS16 LE
or CF32 LE, optionally with a fixed-frequency SigMF sidecar. Metadata sets
format, rate and center. Without it, set the correct center, format and rate
yourself. Supported rates are 2.046–8 MSPS and the full 2.046 MHz channel
must fit. **Process as fast as possible** uses a repeatable number of search
cells per block. The live tuner settings are preserved.

**Export GPS observations & navigation** includes the input description,
receiver label, constellation, PRN, signal, RF carrier, sample-clock domain,
sample index and rate, Doppler, code phase, GPS week and transmit TOW. Range
and satellite clock values are present for observations used in the fix.
The sample index timestamps a measurement within a particular continuous
stream. A new receiver session or discontinuity changes the domain. Live receiver IDs include a connection identifier. Replaying a file uses
the hardware label when available, which may repeat across recordings. Combining receivers would need calibrated
timing and simultaneous RF. Location and time can be present in the export.

The most recent 64 validated messages retain 600 received hard symbols, 300
decoded bits, CRC status, polarity, type and timing per CNAV message. Channels
also retain a rolling 1,200 symbols and the latest rejected candidate when
available. Use `cnav.crcValid` for CNAV. The legacy `parityValid` field applies
only to LNAV.

## Verification

Run from the repository root. Browser checks use the local dev server.

```sh
cargo test --manifest-path wasm/Cargo.toml --release --locked --no-default-features --features gps
cargo test --manifest-path wasm/Cargo.toml --release --no-default-features --features gps benchmark_cnav -- --ignored --nocapture
npm run test:gps-l2c
GPS_WASM_MODULE=gps npm run test:gps-l2c
GPS_L2_SECONDS=244 npm run test:gps-l2c
npm run test:browser:gps-l2c
GPS_L2_IQ=/path/to/fix.cu8 GPS_L2_META=/path/to/fix.sigmf-meta npm run test:browser:gps-l2c
GPS_L2_IQ=/path/to/fix.cu8 GPS_L2_META=/path/to/fix.sigmf-meta npm run test:gps-l2c-cache
```

The optional browser recording must contain enough signal for a standalone
position. The generated PRN 1 test emits valid default messages without orbit
data. It exercises code drift, arbitrary block sizes, C/N₀, pilot alignment,
loss and reacquisition every 40 seconds. A separate 16-PRN test starts at
known CM delays and checks simultaneous tracking through CL rollover.

- The final states for **all 115** CM and CL assignments match
  [IS-GPS-200N](https://www.gps.gov/sites/default/files/2025-07/IS-GPS-200N.pdf),
  Tables 3-IIa/b and 6-II. A separate chip-for-chip comparison matched all
  CM sequences against [GNSS-SDR](https://github.com/gnss-sdr/gnss-sdr/blob/3fcb502aeb618968cd24492010fb8186f122efda/src/algorithms/libs/gps_l2c_signal_replica.cc)
  and all CL sequences against [PocketSDR](https://github.com/tomojitakasu/PocketSDR/blob/b7e40136afa2e19e3237fdb25044794dab6d8284/python/sdr_code.py).
- [GNSSTk G01 broadcast data](https://github.com/SGL-UT/gnsstk/blob/55ea33448ed76b3ec0dae3f28aea70e3574c26ca/core/tests/NewNav/CNavTestDataDef.hpp)
  and its [expected parameters](https://github.com/SGL-UT/gnsstk/blob/55ea33448ed76b3ec0dae3f28aea70e3574c26ca/core/tests/NewNav/PNBGPSCNavDataFactory_T.cpp)
  check FEC, frame timing, week 2060, clock and orbital fields. The L2-only
  solver fixture uses seven public broadcast message triplets with independently
  simulated transit times at 45° N, 93° W, 250 m and a 150 µs clock bias.
- The [published 3 MSPS L2 sample by Ramos and Fernández-Prades](https://doi.org/10.5281/zenodo.1184601)
  yielded ten tracks, 160 CRC-valid messages and zero losses. Its orbit
  reference time of 7,200 s lies outside the supported fit window at the
  observed transmit times, and it contains no MT30. It exercises tracking
  and message recovery. The solver correctly withholds position. Extract
  `L2_signal_samples.tar.xz` and point `GPS_L2_CAPTURE` at the signed I/Q file
  when running the native GPS tests. The native fixture converts signed bytes
  to CU8. Signed 8-bit IQ cannot be opened directly as unsigned CU8.
- A separate **over-the-air** 210 s recording at 2.4 MSPS yielded a seven-satellite
  standalone L2 fix with zero tracking losses and 1.67 m final range residual
  RMS in Chrome replay. A separate WASM run limited search to the first 48 s,
  first fixed near 63 s, and ended with six satellites. Its final position
  differed horizontally by about 4.5 m from a subsequent nine-satellite L1
  run. The positions have no surveyed ground truth. The private IQ and receiver
  coordinates are excluded from the repository.

The cache test runs the live WASM restart API twice on the same CU8 input
with its SigMF capture date and a temporary in-memory cache. It uses 16
search cells per block. On the 210 s recording, seven restored orbits reduced
time to first fix from **62.5 s to 26.5 s** of RF. All contributing satellites
had fresh CRC-valid timing. The test also rejected a week-old cache. Actual
time depends on acquisition, message timing and reception.

### Performance snapshot

On an AMD Ryzen AI 7 350 with Node 26, a 244 s SIMD WASM run at 2.4 MSPS took
203 ms for the initial 161-bin single-PRN search and verification. Ingestion
and tracking averaged 18.8 ms per second of RF, including navigation. The
WASM heap was 10.3 MiB after warmup and stayed within the 4 MiB growth guard.
A native release benchmark of CNAV pair decoding and frame search alone took
56 ms for 200,000 symbols. These timings exclude signal generation. The full
32-PRN search uses 401 bins per PRN at default settings and requires much
more work than the single-PRN test.

The L1 regression benchmark tracked 12 channels at 2.4 MSPS. Across three
runs the median processing times per 65,536 samples were 4.02 ms in the
previous portable build, 3.79 ms in the new portable build and 3.77 ms with
SIMD. Browser scheduling, device speed and signal strength affect actual
performance. The 16-channel test does not establish phone capacity.
