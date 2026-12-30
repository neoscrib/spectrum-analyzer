# GPU acceleration

In **Processing → DSP acceleration**, choose a mode before starting reception,
replay or local transcription. The app saves this preference with the other
receiver settings. **Recent acceleration checks** shows the latest decision for
each workload, including measured times or the reason for falling back.

- **Automatic** is the default. It switches a workload to WebGPU when its
  measured time is less than 90% of the CPU time. It can keep a single FFT on
  CPU while rendering the same spectrum on GPU.
- **CPU only** skips the app's WebGPU probes, shaders and GPU speech engine.
  The browser can still use its normal graphics compositor.
- **Prefer GPU** tries each compatible path even when the CPU wins the timing
  comparison. This can increase latency. Use it to compare results on a
  particular machine.

The app needs a secure context and a hardware WebGPU adapter for acceleration.
Availability can differ between a window and a worker. The app checks each
where it runs. It needs no GPU on the server. WebGPU adds no network service.
The PWA caches the code and shaders for offline use. Speech weights are a
separate opt-in download.

## What runs where

| Workload | GPU work | CPU work |
| --- | --- | --- |
| Shared spectrum and waterfall | Smooth and hold FFT bins, find the maximum per column, render the trace and a circular waterfall history | Draw the scale, labels, channel, cursor and search overlays, and export the composite PNG |
| RF spectrum | 8,192-point Hann FFT, DC removal, shift and dBFS conversion on CU8 input | Short blocks, CS16 and CF32 use the existing FFT |
| WFM multiplex FFT | Remove DC, apply a 4,096-point Hann FFT to each real discriminator window and average one-sided linear power | Assemble windows, convert averaged power to dB and publish the visible bins |
| WFM multiplex plot | Find the strongest bin per column and render the trace and fill at the selected dB range | Draw the scale, band shading and reference markers |
| Find Frequency | Up to 64 complete, settled 2,048-point CU8 FFTs per submission | Keep partial blocks, count clipping, estimate noise and rank peaks |
| DMR and NFM | Mix, filter and decimate several channels in a single dispatch | Decode and play audio, apply squelch, handle protocol and call state |
| GPS | Batch inverse FFT correlations for live L1 and L2C acquisition | Generate reference and input spectra, score peaks, verify on fresh samples, track satellites and solve position |
| METEOR-M | Calculate raw and fourth-power spectra together for carrier bias estimation | Check contrast, time consistency and tuning limits, then decode LRPT |
| GOES | Sample and render sparse preview rows, including transparent gaps | Decode HRIT, assemble products and export full-resolution PNGs |
| Whisper | Run the optional whisper.cpp WebGPU backend in the inference worker | Prepare speech, run Silero VAD, and provide threaded or single-thread fallback |

Every decoder uses the shared RF display path while it is visible. The
protocol decoders remain lazy. Their state machines run in their existing
workers. Hiding the plot stops its updates and RF FFTs. Recording always
receives the original IQ bytes.

Opening **Multiplex spectrum** starts two independent checks. At 240 kSPS
the decoder groups six FFT windows per update at the default 10 fps or
two at 30 fps. Changing refresh or decay preserves the average and partial
FFT window, then benchmarks the new batch settings. The GPU keeps the running
power average and returns only the 0–65 kHz bins. Audio processing continues
during readback. One additional batch can wait for the GPU. If the GPU fails
or the queue fills, the CPU reprocesses
the outstanding samples from the last completed average. The plot redraws
when data, controls or dimensions change. Closing the view stops both workloads
and releases their GPU resources.

Multi-channel filtering uses the 2.4 MSPS CU8 path. Automatic leaves a single
channel on its native path. NFM implements the three-stage decimator as the
equivalent 73-tap response. The GPU uses floating point in place of the
native fixed-point integrators, so small numerical differences are expected.
The receiver retains a short tail of raw IQ for re-priming the native mixer
and filter if the GPU goes away. DMR drains its filter delay at EOF.

## Reading the timings

Streaming trials run on successive real blocks after the shader loads.
The comparison uses the median after dropping the first timing on each
backend. Compute timings include uploads and result readback. GPS reports
time per Doppler cell. Plot timings measure main-thread work through canvas
submission. They do not measure total GPU execution time or power consumption.
Whisper times a warmed, generated silence clip with the VAD gate bypassed.
It loads the two engines sequentially during automatic calibration. Prefer GPU
skips the CPU speech benchmark.

A short run might end before calibration finishes. Times depend on the
workload, browser, drivers, power settings and current contention. Automatic
can select different backends on a new run. A slow or failed readback returns
the block to the native path. Losing the display device can restart the
waterfall history. A GPU speech failure retries the pending clip once on CPU.

## Verification

Run the Vite dev server and use a second terminal for these tests. The default
browser check exercises fallback, persistence, freeze/resume and phone layout.
The hardware run requires a real adapter and checks the GPU outputs against
synthetic signals, including recovery from device loss.

```sh
npm run test:browser:gpu
GPU_HARDWARE=1 npm run test:browser:gpu
GPU_HARDWARE=1 npm run test:browser:multiplex
```

Use `CHROME_PATH` to choose Chrome. `GPU_FLAGS` accepts space-separated test
browser flags. For example, this Linux workstation used
`GPU_FLAGS=--enable-features=Vulkan`. These options only affect the test browser.

The GPU check compares multiplex bin levels against the CPU at 192 and
240 kSPS. The multiplex check verifies the pilot and RDS sidebands, vertical
zoom, forced mono and uninterrupted playback through display device loss.

To include local speech tests, first download the two fixture models.
The offline test serves the production build, removes the server and reloads
before running recognition.

```sh
node scripts/fetch-whisper-models.mjs tiny.en-q5_1 silero-v6.2.0
GPU_HARDWARE=1 GPU_SPEECH=1 npm run test:browser:gpu
npm run build
GPU_HARDWARE=1 npm run test:browser:transcription-offline
```
