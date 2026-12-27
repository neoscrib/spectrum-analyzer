#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
whisper_build="${WHISPER_BUILD_DIR:-$PWD/artifacts/whisper}"
whisper_revision=96ec4d9823e9d0211944172da35f9f29134af990
mkdir -p "$whisper_build" public/whisper public/licenses/whisper
if ! test -f "$whisper_build/upstream.tar.gz"; then
  curl --fail --location "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/$whisper_revision" -o "$whisper_build/upstream.tar.gz"
fi
echo "4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7  $whisper_build/upstream.tar.gz" | sha256sum --check
tar -xzf "$whisper_build/upstream.tar.gz" -C "$whisper_build"
whisper_source="$whisper_build/whisper.cpp-$whisper_revision"
# Upstream forces -pthread for every Emscripten build. Gate those two flags so
# the fallback really uses ordinary memory and runs without SharedArrayBuffer.
node --input-type=module - "$whisper_source/CMakeLists.txt" <<'JS'
import fs from 'node:fs';
const p=process.argv[2];let s=fs.readFileSync(p,'utf8');
for(const language of ['C','CXX']) {
 const regex=new RegExp(`set\\(CMAKE_${language}_FLAGS(\\s+)"\\$\\{CMAKE_${language}_FLAGS\\}(\\s+)-pthread"\\)`);
 if(!regex.test(s))throw Error('Upstream pthread flag changed');
 s=s.replace(regex,`if(SPECTRUM_THREADS)\n    $&\n    endif()`);
}
fs.writeFileSync(p,s);
JS
for mode in single threads webgpu; do
  whisper_gpu=OFF
  cpp_flags=""
  whisper_thread=OFF
  whisper_flags="-O3 -msimd128"
  if test "$mode" = threads; then whisper_thread=ON; whisper_flags="$whisper_flags -pthread"; fi
  if test "$mode" = webgpu; then whisper_gpu=ON; cpp_flags="-fwasm-exceptions"; fi
  emcmake cmake -S wasm/whisper -B "$whisper_build/$mode" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release -DWHISPER_SOURCE="$whisper_source" -DSPECTRUM_THREADS="$whisper_thread" \
    -DGGML_WEBGPU="$whisper_gpu" -DGGML_WEBGPU_JSPI=ON \
    -DCMAKE_C_FLAGS="$whisper_flags" -DCMAKE_CXX_FLAGS="$whisper_flags $cpp_flags"
  cmake --build "$whisper_build/$mode" -j 8
  cp "$whisper_build/$mode/spectrum_whisper.js" "public/whisper/whisper-$mode.js"
  cp "$whisper_build/$mode/spectrum_whisper.wasm" "public/whisper/whisper-$mode.wasm"
  # Glue's own filename is also the pthread bootstrap URL.
  sed -i "s/spectrum_whisper\./whisper-$mode./g" "public/whisper/whisper-$mode.js"
done
cp "$whisper_source/LICENSE" public/licenses/whisper/whisper-LICENSE.txt
# ggml is vendored under whisper.cpp's root MIT license in this revision.
node --input-type=module <<'JS'
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const paths=['wasm/whisper/bridge.cpp','wasm/whisper/CMakeLists.txt','scripts/build-whisper.sh',
  ...['single','threads','webgpu'].flatMap(mode=>['js','wasm'].map(ext=>`public/whisper/whisper-${mode}.${ext}`))];
const sha256=Object.fromEntries(paths.map(path=>[path,createHash('sha256').update(fs.readFileSync(path)).digest('hex')]));
fs.writeFileSync('public/whisper/build.json',JSON.stringify({upstream:'96ec4d9823e9d0211944172da35f9f29134af990',
  compiler:execFileSync('emcc',['--version'],{encoding:'utf8'}).split('\n')[0],sha256},null,2)+'\n');
JS
