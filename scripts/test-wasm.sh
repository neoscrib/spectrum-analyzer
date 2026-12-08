#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
cargo test --release --manifest-path wasm/Cargo.toml --locked
node scripts/check-modules.mjs
node scripts/check-wasm.mjs
node scripts/check-wwv.mjs
node scripts/check-armer.mjs
node scripts/check-nfm.mjs
node scripts/check-ook.mjs
node scripts/check-rtl433.mjs
node scripts/check-same.mjs
node scripts/check-adsb.mjs
node scripts/check-gps.mjs
GPS_WASM_MODULE=gps_simd node scripts/check-gps.mjs
node scripts/check-ais.mjs
