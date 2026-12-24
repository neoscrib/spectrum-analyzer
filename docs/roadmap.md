# Improvement roadmap

Implement each change as a reviewable slice, preserve receive-only behavior and
continuous sample ownership, and run the relevant native/WASM, browser and
responsive checks before committing. Generated tests do not replace field data.

## Software work

- [x] Gate image publication on frontend tests, shipped WASM regression checks,
  decoder loading/disposal, mobile layout and offline app checks. Keep Go tests
  in the container build; do not require radio hardware or private RF fixtures.
- [x] Improve replay consistency: share fixed-frequency SigMF inspection and
  replay controls, expose supported format/rate constraints, and preserve input
  provenance. Keep Meteor's specialized timing/Doppler controls.
  See [supported replay formats and controls](replay.md).
- [x] Add P25 Trunking control-channel failover using learned/saved alternate control
  frequencies, without losing the configured listen/alias policy. Validate loss,
  recovery, capture bounds, cancellation and receiver disconnect behavior.
- [x] Preserve higher-resolution IQ through compatible SoapySDR capture and
  recording paths; keep existing decoder and source format limits explicit.
- [x] Reconcile stale validation claims and replay descriptions with known tests
  and user-confirmed reception.
  See the [validation matrix and next field inputs](validation.md).

## Field validation

- GPS: sustained Pixel 5 acquisition/tracking and an antenna-derived position fix.
  The initial user-reported Pixel 5 run did not disconnect, but acquired no
  satellites with a passive antenna. A bias tee is on order. Desktop CPU-pressure
  simulations and public RF replay already pass; sustained phone tracking,
  thermals/USB behavior and powered-antenna reception still need field evidence.
- P25 Trunking Phase II: confirm real two-slot voice reception. Phase I reception is
  user-confirmed; generated Phase II RF/audio passes.
- AIS/ADS-B and WWV/SAME: confirm local over-the-air operation with suitable
  antennas/signals; retain the existing generated and public-recording evidence.
- Meteor: validate a fresh live pass with automatic Doppler/bias correction.

## Larger follow-on designs

Phase I CQPSK/LSM simulcast, multi-block P25 summaries/transmitted talker aliases,
GPS velocity and additional protocols are separate decoder projects. Select a
target and obtain representative RF fixtures before implementing each. ATSC also
needs suitable wideband hardware and recordings. These are not implied to work
by the current capture-rate support.
