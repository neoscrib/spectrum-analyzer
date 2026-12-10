#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
cargo test --release --manifest-path wasm/Cargo.toml --locked
bash scripts/test-wasm-artifacts.sh
