"""Check a 2.4 MSPS CU8 recording independently of the WASM tracker.

Pass the CU8 path, analyze:gps-loss summary.json, a strong PRN and its
approximate received carrier offset in Hz. Requires NumPy. Only short
windows around each loss are read. Delay shifts are modulo one C/A period.
"""

import argparse
import json

import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("cu8")
parser.add_argument("summary")
parser.add_argument("prn", type=int, choices=range(1, 33))
parser.add_argument("carrier", type=float)
args = parser.parse_args()
with open(args.summary, encoding="utf8") as file:
    summary = json.load(file)
samples = np.memmap(args.cu8, dtype=np.uint8, mode="r")
if (
    summary["seconds"] * 2400000 != summary["sample"]
    or samples.size != 2 * summary["sample"]
):
    parser.error("Expected the corresponding 2.4 MSPS CU8 file")

# G2 delays instead of the tracker's tap pairs. One complex sample per
# integer RF tick, no knowledge of the tracker's NCO, bit phase or C/N0.
delays = [
    5,
    6,
    7,
    8,
    17,
    18,
    139,
    140,
    141,
    251,
    252,
    254,
    255,
    256,
    257,
    258,
    469,
    470,
    471,
    472,
    473,
    474,
    509,
    512,
    513,
    514,
    515,
    516,
    859,
    860,
    861,
    862,
]
a = b = 1023
g1, g2 = [], []
for _ in range(1023):
    g1.append(a >> 9)
    g2.append(b >> 9)
    a = ((a << 1) & 1023) | (((a >> 2) ^ (a >> 9)) & 1)
    b = ((b << 1) & 1023) | (
        ((b >> 1) ^ (b >> 2) ^ (b >> 5) ^ (b >> 7) ^ (b >> 8) ^ (b >> 9)) & 1
    )
code = 1 - 2 * (np.array(g1) ^ np.roll(g2, delays[args.prn - 1]))
k = np.arange(2400)
template = np.fft.fft(code[k * 1023 // 2400]).conj()
carrier = np.exp(-2j * np.pi * args.carrier * k / 2400000)

print(
    "Approx RF second | block | sample in block | peak shift | peak/mean before, after"
)
for event in summary["groups"]:
    start = max(0, round(event["first"] * 1000) - 300)
    raw = samples[start * 4800 : (start + 400) * 4800]
    if raw.size != 400 * 4800:
        continue
    iq = (raw.astype(np.float32) - 127.5).view(np.complex64).reshape(-1, 2400)
    power = abs(np.fft.ifft(np.fft.fft(iq * carrier) * template)) ** 2
    power /= power.mean(axis=1, keepdims=True)
    sides = np.array([power[:40].mean(axis=0), power[-40:].mean(axis=0)])
    old, new = sides.argmax(axis=1)
    shift = (new - old + 1200) % 2400 - 1200
    left, right = sides.max(axis=1)
    if min(left, right) < 4 or abs(shift) < 5:
        print(f"{event['first']:.3f} s: no clear separated peaks")
        continue
    # Maximum change point of the two local correlation energies, 1 ms grid.
    before = power[:, (old + np.arange(-2, 3)) % 2400].sum(axis=1)
    after = power[:, (new + np.arange(-2, 3)) % 2400].sum(axis=1)
    ms = start + np.argmax(np.cumsum(before - after)) + 1
    block, offset = divmod(ms * 2400, 65536)
    print(
        f"{ms / 1000:9.3f} | {block:5} | {offset:5} | {shift:+5} | {left:.1f}, {right:.1f}"
    )
