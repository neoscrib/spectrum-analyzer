# AIS maritime tracking

Implementation map: `wasm/ais/` contains the pinned demodulator, build patch and
bounded adapter; `src/dsp/ais-plugin.ts` owns WASM/worker integration;
`src/ais/{model,parse,tracker}.ts` contain fields, NMEA and vessel state;
`src/components/AisPanel.tsx` supplies the UI; `TrackingMap.tsx` is shared with
ADS-B. Decoder/settings/capture/replay/recording registration is integrated in
the existing files. `scripts/*ais*` and `src/ais/ais.test.ts` cover validation.

Choose **AIS · maritime vessels** under Decode as. Spectrum receives, demodulates
and parses AIS from IQ in its existing decoder worker. Unlike ADS-B's aircraft
reports at 1090 MHz, AIS describes maritime ships and infrastructure on VHF.
It is receive-only: this feature does not transmit identities or radio messages,
and it does not fetch positions from an internet vessel tracker.

## Tuning and hardware

Default capture center: **162.000 MHz**, with both channels selected:

| Channel | Frequency | Channel plan |
| --- | --- | --- |
| AIS 1 / A | 161.975 MHz | VHF 87B |
| AIS 2 / B | 162.025 MHz | VHF 88B |

Both sit 25 kHz from center, away from the RTL-SDR's center artifact. The 75 kHz
decoder selection covers the pair; each gets a separate 25 kHz receive channel.
Use 2.4 MSPS on the existing RTL-SDR. Display span, RF sample rate and channel
filters remain separate; hiding spectrum/waterfall does not stop AIS decoding.
Other centers work if the complete selected channel passbands remain captured.

The RTL-SDR Blog V4 and NESDR SMArt V5 cover these frequencies. A marine-band VHF
antenna, placed high and away from obstructions, is preferable. A quarter wave
at 162 MHz is approximately **46 cm / 18.2 inches**, before practical tuning and
construction adjustments. Reception depends on line of sight, terrain, antenna
height and transmitting vessels. Near rural Mora, Minnesota, sparse or absent
AIS reception can be normal; a good antenna cannot create traffic out of range.

The settings accordion can select AIS 1 or AIS 2 alone. Dual-channel reception
needs at least **96 kSPS**; single-channel IQ needs at least **48 kSPS**. Input
rates up to 20 MSPS are accepted when the connected source supports them. The
fixed AIS frequency plan is validated against the actual capture band. A
narrow remote stream cannot gain missing RF bandwidth through upsampling.

## DSP and framing

AIS uses 9600 bit/s Gaussian minimum-shift keying, BT 0.4, modulation index 0.5.
The isolated `ais.wasm` module uses pinned MIT libaisdemod code with the
instrumentation documented in [UPSTREAM.md](../wasm/ais/UPSTREAM.md).

One full-rate input pass normalizes CU8/CS16/CF32 and translates the channel pair.
A three-stage bounded moving-average/CIC response reduces high-rate IQ before
per-channel work. At 2.4 MSPS, the common stage decimates 12× to 200 kSPS.
Per-channel NCOs, anti-alias decimation and sharp Kaiser filters precede the
FM phase discriminator and Gaussian matched filter. Normalized recursive NCOs
avoid per-sample sin/cos calls. Filter state survives arbitrary input buffers.

Eight fractional symbol phases recover timing without spending a short burst
acquiring a timing loop. Three slicer biases, together with slow discriminator
DC/AFC tracking, tolerate residual carrier error. NRZI transitions recover bits;
HDLC flags delimit still-stuffed bits; de-stuffing precedes CRC-16/X-25 validation.
This preserves the AIS byte order and LSB-first over-air transmission convention.
Training sequences are observed for diagnostics; a clipped training sequence
does not automatically reject an otherwise correctly framed, FCS-valid packet.

Only FCS-valid payloads enter parsing. Adjacent phase hypotheses for the same
burst are merged in a 0.5 ms window; separately transmitted repetitions are
retained. Raw payload hex, original FCS bytes, bit length, channel, filtered signal
level and source sample-end timestamp accompany every retained message. Time
tags include receive-filter latency; they are not calibrated transmit times.

Native working buffers and a 128-frame output queue are preallocated. Input is
copied into WASM once; the original worker-owned IQ buffer returns intact for
spectrum and recording. No full-rate per-channel copy or hot-path allocation is
needed. Retunes/configuration changes recreate state. A discontinuity resets
filters/framing and invalidates current navigation/trails. Existing input-overload
protection remains active; samples are not silently dropped for throughput.

## Message support

| Types | Parsed information |
| --- | --- |
| 1, 2, 3 | Class A position, speed, course, heading, rate of turn, navigation status, accuracy, RAIM, UTC second and radio state |
| 4, 11 | Base station / UTC response: date, position, positioning-system type, integrity, radio state |
| 5 | Name, callsign, IMO, vessel type, dimensions/reference point, draught, destination, partial ETA and terminal status |
| 9 | SAR aircraft position, altitude, speed/course, timestamp, integrity, radio state |
| 18, 19 | Class B navigation, capabilities; extended name, type and dimensions |
| 21 | Navigation aid type/name/extension, position, dimensions, virtual/off-position indicators |
| 24 A/B | Independent name and static-detail reports, including auxiliary-craft mothership MMSI |
| 27 | Coarse long-range position, speed/course and navigation/integrity indicators |
| 6, 8 | Binary destination/header, DAC/function ID; application bytes retained raw |
| 7, 13 | Acknowledged MMSIs and sequence numbers |
| 10, 12, 14 | UTC inquiry destination and addressed/broadcast safety text |
| 20 | Data-link slot reservation fields |
| 25, 26 | Binary addressing/structure headers, data span, and radio state when present |

Types 15, 16, 17, 22 and 23, reserved/new types, and application-specific binary
bodies retain raw payload and the common header but are not interpreted. The
primary 161.975/162.025 MHz channel plan is implemented; separate long-range
75/76 channels and satellite-specific reception modes are not selected here.

Unavailable positions, speed, heading, turn rate, destination and ETA parts are
explicitly represented as unavailable. Out-of-range coordinates never create
markers. Type 27 uses its coarser scaling. Speed/altitude upper-range indicators
are retained. ROT ±127 indicates a reported turn direction/threshold, not a
fabricated exact turn rate. ETA has no inferred year; a position-report UTC
second is not promoted to an invented full date.

## Vessel registry, map and inspection

The worker merges reports by nine-digit MMSI. Type 24 A/B parts can arrive in
either order without erasing the other part. Every field retains its own source
time and message type. Defaults are 180 s position freshness, at most 180 s for
navigation fields, 6 h for static fields, 20 min vessel expiration and 20 min
trails. These periods are configurable; stale fields display as unavailable.
Live-view ageing continues when reception stops; replay uses the recording's
sample clock and freezes on its final snapshot.

The registry holds at most 512 entities, 256 trail points and eight recent messages
per entity; the raw history holds the latest 128 messages. Unique-MMSI tracking
is bounded at 4096 and reports a lower bound if saturated. Session diagnostics
count all accepted frames, including those no longer in the retained history.

Ships, base stations, aids, SAR aircraft and unknown entities remain distinct.
Unknown/no-position entities can appear in the list without an invented map
location. Filtering and column sorting run locally. Select a list MMSI or map
marker to inspect it. Markers use heading/course when available and a neutral
dot when direction is unknown. Trails split at the antimeridian. The shared
Leaflet `TrackingMap` is also used by ADS-B.

Receiver coordinates are optional manual settings, used only for distance,
bearing, receiver marker and range rings. Follow tracks the selected entity;
Fit includes the visible filtered entities. OpenStreetMap tiles can be disabled,
leaving the local geographic overlay, markers and trails functional offline.
No external vessel identity API is required. As with ADS-B, Web Mercator markers
are limited to ±85° latitude; valid polar positions remain in the data.

Diagnostics distinguish unique FCS-valid frames from **symbol-phase hypothesis**
counts for training, flags, FCS rejects and stuffing/framing failures. These
counters are not a physical packet error rate. Frequency offset is a tracked
discriminator AFC estimate from a valid frame; filtered IQ power is not calibrated
antenna-port power. Both include receiver/transmitter impairments.

Raw messages can be inspected as hex, binary and parsed fields. JSON exports
include retained raw messages, registry fields, sample tags, settings, diagnostics
and input metadata. NMEA export produces receive-only `!AIVDM`, with channel,
six-bit armor, sequential multipart IDs, final-fragment fill bits and XOR checksum.
Every sentence including CRLF fits 82 characters. Exports cover the **retained
history**, not an unlimited session archive; record IQ for complete reprocessing.

Vessel identity, voyage and navigation data are unverified self-reports. This is
a signal-inspection application, not a certified navigational aid.

## Replay and recording

Open **Replay AIS IQ** and select raw IQ or a SigMF data/metadata pair. Formats:
`cu8`, `ci16_le` (raw `.cs16`), legacy `ci16` interpreted as LE, and `cf32_le`.
Metadata supplies the nominal rate, center and capture timestamp; original
metadata, including hardware/gain fields when present, survives JSON export.
Multiple/retuned capture files and incomplete samples are rejected explicitly.

Normal playback follows the recording clock. **Process as fast as possible**
uses the same sequential, backpressured worker pipeline without real-time pacing;
UI publication is also bounded by wall time. Both modes produce the same sample-
tagged frames. The existing IQ recorder saves original live IQ and `spectrum:ais`
settings in SigMF. Replay/export does not substitute online traffic for RF data.

## Verification and benchmarks

```sh
# Emscripten 7.0.0 on PATH; compiled glue + WASM + declaration are versioned.
npm run build:ais
npm run test:ais
npm run test:browser:ais         # Dev server on 127.0.0.1:5176

# Optional authentic public IQ, ~600 MB download, verified SHA-256:
python3 scripts/fetch-ais-fixture.py
AIS_CAPTURE="$PWD/artifacts/ais/sdrangel-ais.cs16" AIS_LONG=1 npm run test:ais
AIS_CAPTURE="$PWD/artifacts/ais/sdrangel-ais.cs16" npm run test:browser:ais

# Independent test-only message parser and vector generator:
python3 -m venv artifacts/ais-python
artifacts/ais-python/bin/pip install pyais==3.3.1
artifacts/ais-python/bin/python scripts/generate-ais-vectors.py
artifacts/ais-python/bin/python scripts/compare-ais.py
```

For the optional RF oracle, build [AIS-catcher](https://github.com/jvde-github/AIS-catcher)
commit `dd40d59338c08a82742080ec0ffe5cc5394e1591` with CMake (`-DMINIMAL=ON` and
SDR driver options disabled), then run:

```sh
AIS-catcher -r CS16 artifacts/ais/sdrangel-ais.cs16 -s 250000 -o 4 \
  > artifacts/ais/catcher-real.jsonl
artifacts/ais-python/bin/python scripts/compare-ais.py
```

The [SDRangel public recording](https://www.sdrangel.org/iq-files/) is genuine
received IQ, 250 kSPS at 162 MHz, dated May 4, 2021, with Thames-area vessels.
The downloader verifies archive SHA-256 and SDRIQ header/ZIP CRC, then converts
the first 60 s from signed-24-in-32 to signed-16 without resampling. The original
file/archive is neither redistributed nor installed with Spectrum.

Measured results on this development machine:

- **624 valid frames**, 306 on AIS 1 and 318 on AIS 2, **41 MMSIs**, from that
  minute. AIS-catcher's default v2 engine recovers **799 frames / 49 MMSIs**.
  **617 of our 618 distinct channel/payload pairs** are byte-for-byte present in
  its output; the other valid-FCS frame is a plausible repeat from an already
  received vessel. The independent pyais parser verifies all 624 exported messages
  and their decoded common fields. This receiver currently has lower sensitivity
  than AIS-catcher's sequence detector; weak frames can be missed.
- Native WASM processes the minute in approximately **1.3 s**. Full browser fast
  replay, parsing, registry and map complete in approximately **4.3 s** with the
  ordinary spectrum/waterfall hidden.
- **600 s at 2.4 MSPS**, both channels: **3600 generated frames**, no output drops,
  approximately **18.7 s DSP** (31 ms per RF second), fixed **8 MiB WASM memory**.
  These are desktop measurements, not Pixel 5 measurements.
- A Chromium **4× UI CPU-throttle** streaming check completes with decoding active
  and no discontinuities/drops. It is a UI/worker integration stress check; it
  does not reproduce Android hardware or promise 4× slower worker execution.
  AIS-catcher independently recovers all 12 valid packets from the generated IQ
  fixture and rejects its deliberately corrupted-FCS burst.

Tests cover independent pyais types, sentinels, scaling, static-part merging,
freshness/expiry, bounded history, GMSK/NRZI/HDLC/FCS, ±50 ppm symbol-clock error,
±1 kHz carrier offsets, variable chunk boundaries, all three sample formats,
noninteger samples/symbol, capture-center shifts, single-channel 62.5 kSPS,
simultaneous dual-channel traffic, legitimate repeats, corrupt FCS/flag rejection,
noise-only input, stream discontinuities, native allocation cleanup and sustained
processing. The unchanged upstream suite passes 64 checks. Browser checks cover
map/list selection, filtering, raw inspection, NMEA/JSON export, mobile overflow,
offline operation, SigMF replay and clean worker shutdown. ADS-B's shared-map
regression suite also passes.

**Still needs local over-the-air validation:** a suitable antenna and AIS source
in range of the user's physical RTL-SDR, plus performance on the actual Pixel 5.
No claim is made that AIS was received live near Mora during development. Strong
collisions, severe oscillator error, satellite Doppler and very weak signals can
lose packets; first adjust antenna/gain/PPM, check band coverage, and compare a
saved recording if the diagnostic counters are inconclusive.

References: [ITU-R M.1371-6](https://www.itu.int/rec/R-REC-M.1371),
[libaisdemod](https://github.com/ibelinp/libaisdemod),
[pyais](https://github.com/M0r13n/pyais),
[AIS-catcher](https://github.com/jvde-github/AIS-catcher),
[SDRangel IQ source](https://www.sdrangel.org/iq-files/).
