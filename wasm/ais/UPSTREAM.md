# AIS receiver provenance

Pinned MIT-licensed libaisdemod 1.0.0, Pieter Ibelings:
https://github.com/ibelinp/libaisdemod
commit `fcb6c0573bb0742fa3f231556d9d75ed91758dc8`.

`vendor/libaisdemod` contains unchanged source, public header, tests, README and
license. `vendor/SHA256SUMS` verifies it before each build. The application build
does not compile upstream `message.c`; Spectrum parses payloads and generates
fragmented NMEA in TypeScript instead.

`patch.py` generates an instrumented copy in ignored build storage:

- Replace per-sample sin/cos with a normalized recursive channel oscillator.
- Add exact per-channel sample-end tags, training/flag/stuffing/framing counters
  and filtered signal power.
- Keep the eight fractional symbol-phase hypotheses, adding slicers at ±1000 Hz
  residual carrier offset alongside the slow discriminator AFC.
- Allow 48 kSPS single-channel input; dual-channel input still requires 96 kSPS.
- Route completed de-stuffed frames to Spectrum's adapter. The adapter validates
  CRC-16/X-25 and retains original payload/FCS bytes. It merges only adjacent
  timing hypotheses (0.5 ms); legitimate repeated bursts remain separate.

`bridge.c` adds common frequency translation and a bounded CIC3 moving-average
decimator before the upstream channels, following the existing P25 Trunking pipeline's
early decimation approach. All working buffers and the output queue are bounded.
No SDR driver, network service, transmitter or native runtime is required by
the shipped WASM. Emscripten 7.0.0; 8 MiB fixed linear memory, no SIMD requirement.

The unmodified upstream suite passes 64 checks. Spectrum additionally validates
the modified actual WASM with independently encoded pyais messages, its own GMSK
waveforms, and an authentic SDRangel IQ recording compared with AIS-catcher.
AIS-catcher and pyais are validation tools only and are not linked into this
receiver. See `docs/ais.md` for exact reproduction and limitations.
