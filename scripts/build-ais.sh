#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ais_build="${AIS_BUILD_DIR:-$PWD/artifacts/ais-build}"
mkdir -p "$ais_build" src/wasm-ais
sha256sum --check --status wasm/ais/vendor/SHA256SUMS
python3 wasm/ais/patch.py "$ais_build/libaisdemod"
emcc wasm/ais/bridge.c "$ais_build/libaisdemod/src/"{rx,demod,fir,frame}.c \
 -I "$ais_build/libaisdemod/include" -I "$ais_build/libaisdemod/src" \
 -O3 -flto -Wall -Wextra -Werror -D_GNU_SOURCE --no-entry \
 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createAis -sENVIRONMENT=web,worker,node \
 -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH=0 -sINITIAL_MEMORY=8388608 -sSTACK_SIZE=1048576 \
 '-sEXPORTED_FUNCTIONS=["_ais_init","_ais_process","_ais_take","_ais_stats","_ais_free","_malloc","_free"]' \
 '-sEXPORTED_RUNTIME_METHODS=["UTF8ToString","HEAPU8"]' \
 '-sINCOMING_MODULE_JS_API=["wasmBinary","locateFile","print","printErr","onAbort"]' \
 -o src/wasm-ais/ais.js
