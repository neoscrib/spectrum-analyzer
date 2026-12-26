Third-party runtime dependencies

AIS: libaisdemod 1.0.0 (MIT), copyright (c) 2026 Pieter Ibelings.
Pinned source and instrumentation are in wasm/ais/ in the source repository.
Provenance: ais-NOTICE.txt. Complete license: libaisdemod-MIT.txt.
AIS-catcher and pyais are independent validation tools, not runtime dependencies.

GPS L1 C/A receiver is original Rust code following the public IS-GPS-200N
interface specification. RustFFT 6.4.1 and its runtime dependencies are MIT OR
Apache-2.0 (MIT selected); complete license texts: gps-NOTICE.txt.
Public RF validation fixtures are opt-in downloads, never shipped with the app.
Daniel Estévez's Zenodo 6394603 capture is CC BY 4.0. GPS-SDR-SIM is an independent
MIT-licensed test tool only, pinned and described in docs/gps.md.

@jtarrio/webrtlsdr 3.0.7 — Apache-2.0
https://github.com/jtarrio/webrtlsdr
License: webrtlsdr.txt

React / React DOM 19.3.1 — MIT
https://github.com/facebook/react
License: react.txt

lucide-react 1.76.0 — ISC
https://github.com/lucide-icons/lucide
License: lucide.txt

DM Sans and IBM Plex Mono — SIL Open Font License 1.1
Licenses: dm-sans.txt and ibm-plex-mono.txt

wasm-bindgen 0.2.130 — MIT OR Apache-2.0
https://github.com/wasm-bindgen/wasm-bindgen
License: wasm-bindgen-MIT.txt and wasm-bindgen-Apache.txt

The WebUSB lifecycle and FFT infrastructure was adapted from the user's local
armer/web and meteor-m projects. The Rust WFM decoder is original to this project.

WWV JSON serialization runtime dependencies (MIT license selected where dual-licensed):
serde / serde_core 1.0.229 — MIT OR Apache-2.0
serde_json 1.0.154 — MIT OR Apache-2.0
itoa 1.0.19 — MIT OR Apache-2.0
memchr 2.8.3 — MIT OR Unlicense
zmij 1.0.23 — MIT
Their MIT license texts are included by package/version in this directory.

WWV format references: NIST's published WWV/WWVH time-code diagram and broadcast
description. The decoder is original Rust code; no NTP/GNU Radio code is bundled.

P25 Trunking Phase I decoder adapted from the user-provided armer/web project.
sdr-p25 0.1.0, sdr-fec 0.1.0, sdr-stream 1.9.0 — MIT OR Apache-2.0
libm 0.2.16 — MIT
MIT texts selected and included by package/version. sdr-p25 provenance included.
@xmldom/xmldom 0.9.12 — MIT (development-only SDRTrunk XML tests).
SDRTrunk source was used to verify playlist interchange and the Motorola base
station ID wire layout; its code is not bundled. BSI decoding and readable
control descriptions use the existing MIT-licensed sdr-p25 crate.

The NFM demodulator, carrier/noise squelch, CTCSS detector and DCS detector
are original Rust implementations. Signalling parameters and independent DCS
word test vectors follow ETSI TS 103 236 V1.1.1 (2014-01); no third-party
CTCSS/DCS implementation code is bundled. Frequency banks cite FCC, NWS, ARRL
and USCG channel references in the UI and README.

The OOK/binary ASK envelope and pulse decoder is original Rust code. Its .ook
export follows rtl_433's documented text interchange format.

rtl_433 25.12 — GPL-2.0-or-later, compiled separately with Emscripten 7.0.0.
https://github.com/merbanan/rtl_433
Complete bundled source, embedding adapter, build recipe and license details:
rtl_433-NOTICE.txt, rtl_433-25.12-source.tar.gz, rtl_433-bridge.c,
rtl_433-build.sh, rtl_433-COPYING.txt.

Offline service worker: Workbox 7.4.1 (workbox-core, workbox-precaching,
workbox-routing, and workbox-strategies) — MIT
https://github.com/GoogleChrome/workbox
License: workbox-MIT.txt
Built with vite-plugin-pwa 2.0.0; Workbox is bundled locally, not loaded from a CDN.

RDS/RBDS demodulation and group assembly are original Rust code following
NRSC-4 / IEC 62106. The G0 character mapping and an independent transmitted-bit
test vector were cross-checked/adapted from redsea (MIT), Oona Räisänen:
https://github.com/windytan/redsea (b16943e17f6b954c87a70a35307691fc1bf5b735).
License and copyright notice: redsea-MIT.txt.

Optional EAS/SAME audio decoder:
sameold 0.6.0 and sameplace 0.2.0 — MIT OR Apache-2.0 (MIT selected)
https://github.com/cbs228/sameold
Modem, symbol/byte synchronization and three-burst recovery are upstream code.
The vendored 0.6.0 modem has one framing fix for the permitted eighth padding
bit; see wasm/vendor/sameold/UPSTREAM.md in the source repository.
Runtime dependency notices and licenses: same-NOTICE.txt.
The SAME audio taps, attention-tone observer, UI/history and test waveform
construction are original project code. Geographic aliases use public-domain
U.S. Census county/equivalent names; event descriptions use NWS/FCC code tables.

ADS-B / Mode S uses the standalone dump1090-fa WASM core (GPL-2.0-or-later).
See dump1090-NOTICE.txt, dump1090-fa-source.tar.gz, dump1090-bridge.c and
its complete build recipe dump1090-build.sh for provenance and corresponding
source. Leaflet's BSD-2-Clause notice is included. OSM attribution is shown on
its tile layer; external tiles are not included in the offline app cache.

Local speech recognition: whisper.cpp v1.9.6, bundled ggml, optional OpenAI
Whisper weights and Silero VAD (MIT). Emscripten 7.0.0 runtime support (MIT).
Pinned revisions and complete licenses: whisper/NOTICE.txt. Model weights
are user-triggered downloads, never part of the application bundle.

GOES HRIT / EMWIN: rs2 0.1.1, fieldglass-aec 0.6.2, thiserror 2.0.21,
miniz_oxide 0.9.1 and adler2 2.0.1 (MIT selected). License texts, libaec
attribution and goestools reference: goes-NOTICE.txt. RustFFT and dependencies
are covered in gps-NOTICE.txt. Public recordings are not bundled.
