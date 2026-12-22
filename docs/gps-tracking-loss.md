# GPS tracking loss investigation · 22 December 2026

The original measurements below used inline acquisition. See the
[live worker architecture and follow-up tests](gps.md#live-acquisition-and-tracking)
for the subsequent change to acquisition scheduling.

## Finding

The 300 s, 2.4 MSPS CU8 recording contains **eight breaks in RF time**. At each
break the satellites remain detectable, but their spreading codes jump away
from the receiver's predictions. The loops continue correlating the old code
positions. The lock detector eventually removes the channels independently.
Allowing the detector to wait longer would leave the wrong codes in use.

The strongest explanation is **starvation of queued WebUSB reads**. A controlled
pause on the actual receiver reproduced the RF time jump with two reads and
preserved tracking with eight. The file cannot establish which specific browser
task, driver, or device event caused each original interruption. It also cannot
prove that all losses in the separate 862.836 s session shared that cause.

## Evidence from the supplied recording

The file contains 720,000,000 complex samples. The sidecar specifies 32
noncoherent dwells. The reported live configuration used 16. Both original
SIMD replays produced eight clusters with zero index resets and 53 and 56
individual losses respectively (16 and 32). The instrumented receiver
reproduced the same totals. Grouping only previously confirmed channels
excludes a few isolated, early or late declarations.

| Code jump (s) | Block index | PRN 30 delay change (samples) | First failed check (s) | Group trigger (s) | Excess GPS time (ms) | Paired PRNs |
|---:|---:|---:|---:|---:|---:|---:|
| 13.845 | 507 | +657 | 13.941 | 14.643 | 1267.17 | 3 |
| 41.179 | 1508 | +478 | 41.269 | 42.004 | 48.80 | 6 |
| 81.593 | 2988 | −393 | 81.670 | 82.401 | 56.15 | 4 |
| 122.553 | 4488 | −514 | 122.672 | 123.376 | 63.20 | 4 |
| 163.677 | 5994 | +1104 | 163.784 | 164.488 | 53.53 | 6 |
| 205.702 | 7533 | +412 | 205.778 | 206.502 | 73.83 | 7 |
| 248.055 | 9084 | +306 | 248.158 | 248.876 | 69.87 | 7 |
| 289.643 | 10607 | −61 | 289.750 | 290.453 | 57.03 | 2 |

- The first three columns come from an independent NumPy correlator using
  G2 delays, a fixed −3700 Hz carrier, 1 ms FFTs and 40 ms noncoherent
  reference windows. It locates the change between old and new peaks on a
  1 ms grid. The delays wrap every 2,400 samples. They cannot give absolute
  gap lengths. Natural code drift over the comparison window also contributes.
  Peak/mean ratios were 13.4–34.0 on the two sides. All eight jumps fall
  within about 1.3 ms of a 65,536-sample block start. Exact byte boundaries
  and FIFO depth are unknown.
- The other columns use 16-dwell WASM replay. First failure is the earliest
  failed check in the triggering channels' final detector episodes. Trigger
  is the second confirmed channel's declaration. The 10 ms prompt powers
  reveal degradation earlier than the filtered checks. For example, G19
  already dropped around 41.72 s outside the main 250 ms group near 42 s.
- For each PRN with synchronization on both sides, compare parity-validated
  LNAV transmit time extrapolated by code epochs before and after reacquisition
  against elapsed file samples divided by rate. Wrap across GPS weeks. Require
  at least two PRNs and a strict majority within 0.5 ms of the median.
  Reacquisition can take longer than the five-second trace tail, so timing
  pairs continue to accrue for the latest event. One PRN alone or an
  outlying decoded time is insufficient. This estimate includes propagation,
  receiver drift and tracking error. Never infer a precise count of missing
  samples from it. Summed excess was 1.6896 s in both runs. The file's local
  create-to-last-write interval of about 301.70 s is consistent with that
  result but is an imprecise host measurement.

## Live WebUSB comparison

A local instrumented Chrome session used the connected NESDR SMArt v5-C,
external antenna power, tuner AGC, 0 ppm, 1575.420 MHz, 2.4 MSPS CU8,
SIMD, ±10 kHz, 500 Hz steps and 16 dwells. A test-only build varied the
posted read count. After about 120 s, the harness blocked the page thread
once for 112 ms with workers still running. The captures ran for about
155 s apiece. This was a sequential comparison with changing sky conditions.

| Measurement around the deliberate pause | Two reads | Eight reads |
|---|---:|---:|
| Largest observed callback separation | 117.54 ms | 117.47 ms |
| Persistent shift in delivery time relative to samples | +63.1 ms | Within 1 ms of prior level |
| Confirmed channels lost during this event | 3 of 3 | 0 of 3 |
| Worker backlog peak | 1 | 3 |
| Host sequence skips, short transfers, stream resets | 0, 0, 0 | 0, 0, 0 |

Delivery shift compares the median of 30 blocks before the callback gap with
30 blocks beginning 12 blocks after it. Three independent LNAV comparisons
gave +63.27, +63.29 and +63.31 ms with two reads. The first failures were
at 120.758–120.768 s and the declarations at 121.458–121.468 s. The
largest capture-worker duration in the event was 10.26 ms and the largest
acquisition burst 4.20 ms, below the 27.31 ms block duration. With eight
reads all three channels stayed locked for the remainder of the run.
The last 3,072 blocks had a 4.66 ms median and 9.11 ms p99 capture duration.

Before injecting the pause there were two group losses with two reads and
none with eight. A separate 83 s two-read run under concurrent local workload,
without a deliberate pause, produced three groups. The first followed a 62.3 ms
callback interval with about 18.5 ms of persistent delivery shift. Later
losses included one with about 0.75 ms of excess GPS time. A single callback
does not need to exceed 54.6 ms to exhaust the queue if earlier completions
are also pending. Conversely, callback delay alone does not establish data
loss. There are no hardware timestamps or FIFO counters here.

A further **240.93 s live run with eight reads and 32 dwells** had zero
group triggers, short reads, sequence skips, overflows or index resets.
The queue peaked at four blocks. In the final 3,072 blocks, the median
capture-worker duration was 6.39 ms and p99 was 11.75 ms. There were
three individual losses while other PRNs stayed locked. These runs verified
tracking and navigation reception. They did not establish a sustained live
position fix or long-term reliability on a phone.

## Ranked causes and remediation

1. **High confidence in discontinuous input, strong evidence of WebUSB
   starvation as the mechanism.** The file, live test and controls above
   agree. There is no original transfer trace to distinguish an OS or device
   interruption from a specific main-thread stall. In
   [RadioSession.readLoop](../src/radio.ts#L735) RTL GPS now posts eight
   reads instead of two. Seven successors cover roughly 191 ms after the
   first completion, up from 27 ms with one. This adds 768 KiB of requested
   buffers and up to about 164 ms to a full drain on stop or retune. It
   adds no DSP work per sample and does not wait for eight blocks to decode.
   Longer stalls, including the 1.27 s outlier, can still exhaust it.
   If live evidence shows repeated exhaustion, isolate the USB pump from
   page scheduling and remeasure with a bounded queue.
2. **Possible scheduling or driver trigger, exact culprit unresolved.**
   UI rendering, GC, background throttling, OS/USB scheduling and disk
   activity can delay callbacks. No original trace identifies a GC pause.
   An observed long task may overlap a delayed delivery of entirely intact
   samples. Compare callback timing, delivery drift, queue and actual GPS
   time before assigning cause. Moving work to a separate worker would add
   another ownership boundary. Avoid changing it without measurements.
3. **Lower likelihood for these eight clusters, RF degradation or clock
   changes.** Abrupt carrier changes can break all PLLs and an antenna
   interruption can suppress all peaks. Neither alone explains the positive
   LNAV time jumps with strong shifted code peaks. A stopped sampling clock
   or a device-side overrun remains possible. Compare coherent common
   Doppler/FLL changes, prompt powers, DC, clipping and input power at the
   same samples. A constant manual gain comparison can test AGC effects
   without additional processing. Tuner AGC state is requested, actual gain
   is unavailable. Zero clipping cannot exclude front-end overload.
4. **Low likelihood for acquisition interference, lock thresholds, rollover
   or a navigation cascade.** Replays at both budgets and deterministic
   controls below contradict these as primary causes. The timing audit
   below found a real small-block oscillator defect, irrelevant to the
   full-size aligned transfers here. No lock threshold, loop gain, timeout
   or clock estimate was changed. Test with the clean, stalled, slip and
   rollover matrix before changing any tracking behavior.

## Pipeline and timing audit

| Execution context | Ownership and timing |
|---|---|
| Page and RTL driver | [rtl.ts](../src/sources/rtl.ts#L7) keeps tuner configuration in the existing driver. Its upstream bulk helper returned a whole backing buffer and fabricated a zero block on endpoint stall. The app now reads the claimed endpoint directly. Short, even, nonempty views contribute exactly their own bytes. Stalls, partial pairs, empty and oversized reads fail explicitly. No evidence of a zero-filled transfer in this file. |
| Page queue | [readLoop](../src/radio.ts#L735) consumes promises in submission order, refills before dispatch and drains before configuration. [enqueue and pump](../src/radio.ts#L915) allow one in-flight DSP job and 12 waiting blocks at 2.4 MSPS (328 ms). Overflow stops reception. This queue cannot help if the page cannot submit reads. Configuration drains old tuning, discards the old queue and starts another revision. |
| Capture worker | [process](../src/dsp/capture.worker.ts#L65) serializes work, assigns a local sample index and transfers the buffer to [DecoderHost](../src/dsp/decoder-host.ts#L65). Initial configuration awaits loading. A later configuration can pass IQ to display/recording before a new decoder is ready. The first native block need not start at zero. |
| Decoder worker | [decoder.worker.ts](../src/dsp/decoder.worker.ts#L99) processes ordered messages. [gps-plugin.ts](../src/dsp/gps-plugin.ts#L83) calls tracking before search. The wasm-bindgen wrapper copies bytes into native memory and returns owned JSON strings. Original IQ transfers back, then capture measures power, clipping, DC and optional FFT. No shared sample memory, concurrent WASM calls, or retained typed views across growth. |
| Page recording and UI | [Recording](../src/recording/recorder.ts#L51) receives the returned source bytes by ownership transfer. Writes are serialized and overflow ends the prefix. The UI receives GPS status about twice per RF second. An explicit settings apply recreates the receiver. Diagnostics and plot visibility changes do not retune it. Worker errors stop the session. |
| Replay | [replayLoop](../src/radio.ts#L668) reads one 65,536-sample slice at a time with a final short slice and flush. It reaches the same capture, decoder, tracking, navigation and position code. GPS honors the fast replay checkbox. Replay uses the fixed search cap. Live now uses a [dedicated search worker](../src/dsp/gps-search.worker.ts) with [inline fallback](../src/gps/scheduler.ts#L17). Different search times can select different dwells. Delayed identical samples at identical search boundaries produce identical tracking. Replay cannot reconstruct USB timing or replace absent IQ. |

**What a reset means.** [GpsReceiver::ingest](../wasm/src/gps/mod.rs#L296)
increments the counter only if a started receiver sees a different first
sample from the next expected sample. It clears tracking, search, history,
clock, ephemerides, ionosphere, mixer phase and fix. Both expected and
supplied indices are normally derived from the same delivered lengths.
Pre-index missing, duplicated, replaced or reordered bytes can therefore
remain invisible. A new receiver starts fresh counters. A lock loss only
removes that channel and prioritizes its PRN for reacquisition. Multiple
losses can change which PRN is searched next.

**Acquisition.** [The bounded ring](../wasm/src/gps/mod.rs#L387) retains
one recent dwell plus interpolation margin, extended to at least two blocks
for live worker verification after all channels consume the input. An incomplete window postpones search. A scan owns a copy. Only
[acquisition](../wasm/src/gps/acquisition.rs#L103) uses the FFT scratch
and the fresh independent verification dwell. Active PRNs are skipped and
capacity stops searches. Failure can cancel a scan, never another channel.
The original live scheduler, now the fallback, budgets up to 6 ms from 35% of
block time minus mandatory work. A cell can exceed that estimate. Replay uses up to 16 cells per block.
PRN cycles and FFT boundaries do not reset tracking.

**Loop mechanics.** [Channel::process and finish_epoch](../wasm/src/gps/tracking.rs#L131)
preserve fractional code phase, complex oscillator and partial accumulations.
The first incomplete epoch is ignored. Full C/A integrations use RF-derived
dt near 1 ms. The modulo-π Costas angle rejects BPSK sign changes. FLL uses
successive prompt phase differences divided by 2πdt in Hz with a ±250 Hz
limit, gains 0.12 then 0.003 at epoch 500. PLL adds 720 times phase times dt
divided by 2π to frequency and 40 times phase divided by 2π to the NCO command.
The DLL uses half the normalized early-minus-late magnitude at ±0.5 chips,
with proportional 6 and integral 8 times dt in the chip-rate command.
Carrier aiding adds L1 Doppler scaled by 1,023,000 / 1,575,420,000. Large
steps can leave the local correlators outside their useful range.

The second/fourth moment estimate uses a running mean then 1/200 smoothing.
The carrier statistic divides the real squared-prompt mean by estimated
signal power after 100 epochs. During collapse the estimate can reach zero
and the carrier statistic can saturate. Inspect raw prompt power as well.
Passing requires C/N₀ ≥ 27 dB-Hz, carrier lock > 0.55 and absolute filtered
DLL error < 0.3 chips. The good score rises by one and falls by five, so
displayed lock seconds are a score rather than uninterrupted wall time.
Confirmation requires 500. After the first 1,000 epochs, the failure score
rises by one on failure, falls by five on success, and declares loss above
700. The trace retains the first failed epoch of the final score excursion,
a separate consecutive count, and the actual declaration. These detector
times are later than an RF disturbance.

**Navigation and precision.** [LNAV](../wasm/src/gps/nav.rs#L312) evaluates
20 bit phases using epoch modulo 20, parity and transmit time. The
[solution](../wasm/src/gps/mod.rs#L252) uses aligned observations and a
sample-derived clock epoch. [PVT](../wasm/src/gps/pvt.rs#L241) wraps week
differences and solves clock bias without steering tracking. Low residuals
alone do not establish absolute position accuracy. The host date resolves
the week era. JS byte and sample offsets use Number arithmetic without
32-bit coercion. [The ABI](../wasm/src/gps/mod.rs#L423) accepts safe integer
f64 indices converted to u64. The returned u32 count and WASM pointers are
block-local. Code epochs are u64, sample boundaries and loop state use f64,
and the mixer and correlators use local f32 complex values. At these
durations subtracting RF indices before division avoids large time errors.
The oscillator now renormalizes every 1,024 absolute ticks even with tiny
input chunks. The elapsed and good epoch counters saturate rather than wrap
after about 49.7 days. Session loss, gap, search, cycle and LNAV counts are
u32 telemetry, unrelated to 32-bit byte/sample rollover at 447, 895 or
1,790 seconds. Navigation history is bounded (64 frames, 16 per channel).

## Collecting a field failure

1. Select **GPS · L1 C/A GNSS**, apply the desired settings, connect and
   wait for at least two confirmed channels. Record the device, browser,
   active antenna power, visibility of the tab and whether recording was on.
   IQ recording is optional. The diagnostic log starts with GPS.
2. Open **Tracking loss diagnostics**. Leave **Loss window** at 250 ms for
   the first run. It groups declarations on distinct previously confirmed
   PRNs by RF sample time. A wider setting can catch staggered losses. A
   change clears the pending group without restarting the decoder.
3. When a group triggers, keep receiving through **Capture ready**. The
   window targets ten seconds before the earliest failed check and five
   seconds after the last grouped loss. Download **Export latest loss JSON**.
   Keep receiving for another 10–30 seconds if possible. Export again when
   the GPS time comparison appears. A new group replaces the previous one.
   A comparison requires enough synchronized PRNs before and after the loss.
4. For an isolated loss, an error, or an intact comparison run use **Export
   rolling log**. Stopping preserves the available data, including a partial
   tail. Export before retuning, changing receiver settings, reconnecting,
   switching decoders or reloading. The JSON omits raw IQ and position fixes
   but includes timing and satellite observations. Treat it as private.

[The recorder](../src/gps/diagnostics.ts) retains 3,072 blocks plus references
to one captured window. This covers about 84 s at 2.4 MSPS or 25 s at
8 MSPS with full transfers. Startup, early stop, very short transfers or an
unusually long failure episode can shorten coverage. Check `preSeconds`,
`postSeconds` and `complete`. Counters, up to 64 lifecycle records and the
last 128 observed page long tasks are session-wide. Browser long-task support
varies. Latency distributions cover the exported blocks. No UI update is
required to trigger a capture.

- Match `event.losses` to `blocks` by absolute complex sample, using the
  exclusive end of the integration. Compare `trace.promptPower` (ten epochs),
  detailed observations (every 50 epochs and at transitions), first failures
  and declarations. The loss records identify which of the three checks
  failed. Look for common carrier changes, abrupt power changes, a collapse
  of prompt correlation, and whether the detector recovered between checks.
- Use the separate monotonic millisecond times for transfer submission,
  callbacks, page dispatch, worker processing and return. Compare
  `deliveryDriftMs` before and after any spike after the queue catches up.
  A late intact delivery can return to its previous level. A persistent
  step and matching positive `event.clockExcessMs` across PRNs support a gap.
  Read latency includes time queued behind earlier transfers. Worker gaps
  include normal waits for input. Replay has no WebUSB measurements.
- Native storage is reused per block, including bounded search and
  observation vectors with omission counters. Workers forward one serialized
  trace and the page parses it once. Statistics are sorted only on export.
  No block logging to the console or IQ retention is needed.

For an overhead check, a local Node run alternated the original and updated
SIMD engines on the first 40 seconds, discarded 100 warm-up blocks and
measured 1,365 blocks at 16 dwells. Mean processing plus search and periodic
status was 3.80 ms per block for each engine. Serializing, parsing and storing
the trace added 0.047 ms on average and 0.121 ms at p99. The average trace
was 2.74 kB. This excludes browser messaging, rendering and the extra DC
accumulation. A separate paced browser test with simulated 12× native cost
completed 12 seconds each on SIMD and scalar fallback without a queue
overflow or reset. Neither measurement predicts sustained phone performance.

## Reproduction and regression checks

Run from the repository root with the shipped GPS modules and a Node version
supporting TypeScript type stripping. The two replay commands use the local
single-capture CU8 sidecar. Each writes `summary.json` and `latest.json`
under `artifacts/gps/loss/replay-<dwells>`. The independent check uses NumPy
and parameters specific to the supplied recording.

```sh
npm run analyze:gps-loss -- ~/gps-iq/*.sigmf-meta 16
npm run analyze:gps-loss -- ~/gps-iq/*.sigmf-meta 32
python3 scripts/gps-code-jumps.py ~/gps-iq/*.cu8 artifacts/gps/loss/replay-16/summary.json 30 -3700
npm run test:gps-continuity
GPS_WASM_MODULE=gps npm run test:gps-continuity
# With the app running at APP_URL (default http://127.0.0.1:5176)
GPS_LOSS_CAPTURE="$(echo ~/gps-iq/*.cu8)" npm run test:browser:gps
```

The browser check exercises real workers, download, responsive layouts and
the full file. The offline analyzer calls the same WASM directly with fixed
search budgets. It cannot benchmark browser scheduling. The generated
[two-PRN test](../scripts/check-gps-continuity.mjs) exercises the actual
scalar and SIMD receivers with deterministic noise and data transitions.
These outcomes describe this fixture only.

| Change to the continuous control | Expected signature |
|---|---|
| 135 ms pause with identical bytes, arbitrary chunks down to one sample, or ongoing acquisition of a third PRN | Both channels retain identical final tracking telemetry. Only scheduling or search work changes. |
| Missing or repeated samples with continuous host indices | 1 and 2 survive. Each of 4, 8, 16, 32, 64, 128, 512, 1,024 and 65,536 loses both, with first failed score 1, declaration at 701 and zero resets. |
| Explicit index jump forward by one or forward/back by a block | One reset with expected index, both channels cleared immediately. |
| Suppress one signal for 1.25 s | Only that PRN loses lock. No multi-PRN trigger. |
| Both signals removed into noise or common +400 Hz step for 1.25 s | Both lose lock without an index reset. Inspect prompt collapse versus phase/frequency disturbance. Group loss alone cannot tell these apart. |
| Seed near 2³⁰, 2³¹, 2³² and 2⁴⁰ sample boundaries | Continuous epochs, no loss, Doppler within 0.5 Hz and code phase within 0.02 chips of the unseeded control. |

The new native 251-sample chunk regression failed on the original
block-relative oscillator normalization. The eight-read regression failed
on the original two-read pump. Both now pass. USB mock tests also cover
short views with nonzero offsets, stalls, odd and empty reads. For a manual
hardware comparison, use a local test build with only the RTL GPS read depth
changed between two and eight. With at least two steady channels and decoded
time, pause the page thread once for 112 ms, leave workers running, allow
reacquisition and compare exports. Avoid deliberately pausing a session
whose recording you need to keep intact.
