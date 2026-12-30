#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Exercise the shipped binaries without requiring Rust or rebuilding artifacts.
node scripts/check-modules.mjs
node scripts/check-wasm.mjs
node scripts/check-wwv.mjs
node scripts/check-p25.mjs
node scripts/check-nxdn.mjs
node scripts/check-nfm.mjs
node scripts/check-ook.mjs
node scripts/check-rtl433.mjs
node scripts/check-same.mjs
node scripts/check-adsb.mjs
node scripts/check-gps.mjs
GPS_WASM_MODULE=gps_simd node scripts/check-gps.mjs
node scripts/check-gps-continuity.mjs
node scripts/check-gps-search.mjs
node scripts/check-gps-l2c.mjs
node scripts/check-ais.mjs

node scripts/check-whisper-artifacts.mjs
