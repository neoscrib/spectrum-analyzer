#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../wasm/dmr"
root=../..
GOOS=js GOARCH=wasm go build -buildvcs=false -mod=readonly -trimpath -ldflags="-s -w" -o "$root/src/dmr/dmr.wasm" .
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$root/src/dmr/wasm_exec.js"
chmod 644 "$root/src/dmr/dmr.wasm"
