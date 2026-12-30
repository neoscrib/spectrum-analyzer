#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
for decoder in core wfm am wwv nfm ook p25 dmr-voice nxdn same gps goes; do
  name="$decoder"
  if [[ "$decoder" == core ]]; then name=dsp_core; fi
  if [[ "$decoder" == dmr-voice ]]; then name=dmr_voice; fi
  cargo build --manifest-path wasm/Cargo.toml --release --target wasm32-unknown-unknown --locked --no-default-features --features "$decoder"
  wasm-bindgen wasm/target/wasm32-unknown-unknown/release/spectrum_dsp.wasm --target web --out-dir src/wasm --out-name "$name"
done
# Only GPS's optional accelerated artifact requires SIMD. The portable module
# remains available for browsers without fixed-width SIMD support.
RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }-C target-feature=+simd128" cargo build --manifest-path wasm/Cargo.toml --release --target wasm32-unknown-unknown --locked --no-default-features --features gps-simd
wasm-bindgen wasm/target/wasm32-unknown-unknown/release/spectrum_dsp.wasm --target web --out-dir src/wasm --out-name gps_simd
