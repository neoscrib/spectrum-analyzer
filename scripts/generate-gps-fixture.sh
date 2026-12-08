#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Independent RF-only validation. Nothing here transmits a GPS signal.
sim_dir="artifacts/gps/gps-sdr-sim"
sim_commit="28ca29a6719475195e3aabd5930c4ed02d67190f"
mkdir -p artifacts/gps
if [ ! -d "$sim_dir" ]; then
  git clone https://github.com/osqzss/gps-sdr-sim.git "$sim_dir"
  git -C "$sim_dir" checkout --detach "$sim_commit"
fi
if [ "$(git -C "$sim_dir" rev-parse HEAD)" != "$sim_commit" ]; then
  echo "Unexpected GPS-SDR-SIM revision in $sim_dir" >&2
  exit 1
fi
cc -O3 "$sim_dir/gpssim.c" -lm -o "$sim_dir/gps-sdr-sim"
"$sim_dir/gps-sdr-sim" -e "$sim_dir/brdc0010.22n" -l 45,-93,300 \
  -t 2022/01/01,00:00:00 -s 2400000 -b 16 -d 60 \
  -o artifacts/gps/generated-position.cs16 > artifacts/gps/simulator.log 2>&1
echo "Generated independent CS16 RF fixture: 45° N, 93° W, 300 m; GPS week 2190, TOW 518400."
