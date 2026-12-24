# Receive-only radio bridge

Run this helper on the computer connected to the SDR. It makes installed
[SoapySDR](https://github.com/pothosware/SoapySDR/wiki) receivers available to
Spectrum through a WebSocket. It is separate from the hosted Go API; no radio
samples pass through spectrumsdr.com's servers.

## Radios

| Radio family | Connection |
| --- | --- |
| RTL2832U with R820T/R828D (including Blog V3/V4 and common Nooelec devices) | Direct WebUSB in Chrome/Edge; SoapySDR is optional |
| HackRF One / HackRF Pro (standard 8-bit mode) | Direct WebUSB in Chrome/Edge; SoapySDR is optional |
| Airspy R2 / Mini | [SoapyAirspy](https://github.com/pothosware/SoapyAirspy) + libairspy |
| Airspy HF+ / Discovery | [SoapyAirspyHF](https://github.com/pothosware/SoapyAirspyHF) + libairspyhf |
| SDRplay RSP family | [SoapySDRPlay3](https://github.com/pothosware/SoapySDRPlay3) + the vendor's SDRplay API |
| LimeSDR USB / Mini | [LimeSuite](https://github.com/myriadrf/LimeSuite)'s SoapySDR module |
| bladeRF | [SoapyBladeRF](https://github.com/pothosware/SoapyBladeRF) + libbladeRF |
| Ettus USRP | [SoapyUHD](https://github.com/pothosware/SoapyUHD) + UHD |
| ADALM-Pluto | [SoapyPlutoSDR](https://github.com/pothosware/SoapyPlutoSDR) + libiio |
| Other SoapySDR receive devices | Available when their driver supplies CF32 RX, rate, tuning and gain capabilities |

These bridge families use the same adapter and native driver capabilities;
they have **not each been tested on physical hardware**. Direct HackRF control
and conversion have protocol and simulated-browser tests, rather than a
physical HackRF validation. Existing RTL-SDR capture regression tests remain.
Devices with other RTL tuner chips can use the native SoapyRTLSDR module.

## Install and run

Install SoapySDR, its Python bindings, and the module/native SDK for your radio
using the instructions in the relevant project above. On Debian/Ubuntu, the
base packages are `soapysdr-tools` and `python3-soapysdr`; receiver modules are
separate packages or vendor installations. Confirm discovery first:

```sh
SoapySDRUtil --find
SoapySDRUtil --probe="driver=airspy"
```

Use the system Python that matches the installed SoapySDR bindings. From the
Spectrum repository:

```sh
python3 -m venv --system-site-packages .venv
.venv/bin/pip install -r bridge/requirements.txt
.venv/bin/python bridge/sdr_bridge.py
```

Select **Radio source → SoapySDR · bridge**, enter `ws://127.0.0.1:8092`, and
click **Find bridge receivers**. Choose the discovered receiver, set frequency
and gain, and connect. Device arguments may also be entered manually, such as
`driver=airspy`; include a serial number when selecting among multiple radios.
The bridge uses receive channel 0 and the driver's default antenna selection.
Only one client can own a receiver at a time.

### HTTPS and network use

An HTTPS app needs a browser-trusted `wss://` endpoint. Run with a certificate
valid for the bridge's hostname and use the matching URL in Spectrum:

```sh
.venv/bin/python bridge/sdr_bridge.py --cert bridge.pem --key bridge-key.pem
```

By default the helper binds only to loopback and accepts Origins for
`http://localhost:5176`, `http://127.0.0.1:5176`, their port-5177 preview
equivalents, and `https://spectrumsdr.com`. Use repeated `--origin` arguments
for another app origin. Remote binding additionally requires TLS and a token:

```sh
.venv/bin/python bridge/sdr_bridge.py --host 0.0.0.0 \
  --cert bridge.pem --key bridge-key.pem --token YOUR_TOKEN \
  --origin https://spectrumsdr.com
```

Enter the token under **Bridge authentication**. The browser does not persist
the token with source preferences. The helper never opens transmit streams.

## Sample contract and limits

Choose **Capture rate** while the receiver is stopped. RTL-SDR retains its
stable 2.4 MSPS setting. HackRF One/Pro offer 2.4, 4, 6, 8, 10, 12, 16 and
20 MSPS. The SoapySDR bridge advertises rates supported by its driver and
conversion path. Wideband selection switches an incompatible decoder to
**None · spectrum only**; the UI explains each decoder's rate requirements.
The current audio, rtl_433, OOK, P25 Trunking and ADS-B engines use 2.4 MSPS; Meteor
supports its existing replay rates up to 2.4 MSPS. Higher-rate capture does not
silently run these decoders on an incorrectly labeled stream.

**Spectrum and IQ recording retain the selected capture rate, up to 20 MSPS.**
The FFT axis uses that actual rate, display span can cover the full captured
band, and recording duration, sizes, filenames and SigMF use the same sample
clock. At 20 MSPS, CU8 produces **40 MB/s (2.4 GB/min)**; folder streaming avoids
the 64 MiB download-mode limit. **Spectrum IQ replay** accepts CU8/CS16/CF32 and SigMF files
at their recorded rate. Data queues remain bounded and an overload stops
reception instead of silently losing samples.

RTL-SDR passes through unchanged. HackRF's signed 8-bit pairs are converted
exactly to unsigned pairs; its sample-clock command and receive filter follow
the selected rate (15 MHz filter at 20 MSPS). Board identity distinguishes
HackRF Pro, enables its 100 kHz tuning floor, and disables its narrowband
receive filter. This adapter uses ordinary 8-bit I/Q, rather than Pro's
extended-precision or packed half-precision FPGA modes. RF amplifier and
antenna power remain off. HackRF AGC and PPM controls are unavailable.
Blog V4 branding enables its 500 kHz–1766 MHz range; the existing driver
performs its HF conversion.

The bridge asks SoapySDR for CF32 at a native rate at or above the requested
capture rate, then reads back the actual rate. When required, a persistent
[SoXR streaming resampler](https://python-soxr.readthedocs.io/en/stable/soxr.html)
converts to the **requested rate**, not a fixed 2.4 MSPS. Upsampling narrow
hardware to the default 2.4 MSPS remains available for the existing decoders;
requests for higher wideband capture are rejected if the hardware cannot
supply that bandwidth. Device overruns and non-finite input are errors.
**IQ sample format** selects CU8 (default), signed CS16 little-endian, or CF32
little-endian. CF32 preserves the SDK's float32 output without integer quantization;
CS16 rounds/clips to its signed 16-bit range. Spectrum, GPS, AIS and Meteor accept
these higher-resolution formats; other decoders require CU8. Unsupported decoder
choices are explained, and changing to an incompatible format selects Spectrum
only. Formats are fixed for a connection; stop and reconnect to change them.
Use an updated bridge: an older bridge returning CU8 for a CS16/CF32 request is
rejected explicitly. Native format/rate and conversion details
remain visible and are retained in the optional `spectrum:receiver` SigMF
extension. Antenna power follows the native driver's settings and is not
controlled by the bridge.

CS16 needs twice and CF32 four times the CU8 network/disk bandwidth and can use
more CPU. At 2.4 MSPS they produce 9.6 and 19.2 MB/s respectively; at 20 MSPS,
40 MB/s CU8 becomes 80 MB/s CS16 or 160 MB/s CF32. The recorder saves original
post-conversion bytes, before decoder filtering, using `.cu8`, `.cs16` or `.cf32`
and matching `cu8`, `ci16_le` or `cf32_le` SigMF metadata. Sample counts, durations
and memory limits use complete complex samples in the negotiated format.
Physical ADC precision and calibration still depend on the receiver/driver.

This is groundwork for a future wideband decoder such as ATSC 1.0, whose
[A/53 transmission standard](https://www.atsc.org/atsc-documents/a53-atsc-digital-television-standard/)
uses a 6 MHz channel. **ATSC demodulation, transport stream decoding and media
playback remain future work.** A decoder module can declare a wideband rate
requirement and receive the full-rate stream without the old conversion limit.
Hardware timestamps are not propagated; timestamps remain approximate host
receipt time.

The bridge sends fixed 65,536-sample blocks with a sequence and retune
generation. Device overruns, abrupt endings, sequence gaps and full browser
queues stop reception rather than silently dropping samples. Retuning ends
the previous stream, resets conversion state, and starts a new generation.
Client disconnects release the receiver. USB devices without hardware sample
counters still cannot prove that every ADC sample reached the host.

The `open` command's optional `format` field defaults to `cu8`. The acknowledged
receiver info declares the format. The unchanged 16-byte `SIQ1` header contains
little-endian sequence, complex-sample count and retune generation; payload size
is sample count × 2/4/8 bytes for CU8/CS16/CF32. Old CU8 clients remain compatible.
Changing format mid-stream is rejected. Find Frequency measurement and the main
FFT use the negotiated sample layout; clipping is relative to normalized sample
range, not a calibrated hardware saturation counter.

## Development checks

```sh
.venv/bin/python -m unittest discover -s bridge -v
.venv/bin/python bridge/sdr_bridge.py --test-signal --port 18092
# In another terminal, with Vite running:
npm run test:browser:sources
# Self-hosted CS16/CF32 plus the existing CU8 regression (no physical radio):
PYTHON=.venv/bin/python npm run test:browser:precision
```

`--test-signal` opens no hardware. Its NFM signal (or two widely separated tones at higher rates) is explicitly identified as
GENERATED in the UI, filename, and recording metadata. Browser checks exercise
actual networking, capture/decoder workers, WASM audio, retuning, recording,
reconnection and mobile layout, plus a simulated HackRF WebUSB device.

The expanded RTL USB chooser IDs come from the
[Osmocom device table](https://github.com/osmocom/rtl-sdr/blob/master/src/librtlsdr.c).
HackRF requests follow the
[official libhackrf protocol](https://github.com/greatscottgadgets/hackrf/blob/main/host/libhackrf/src/hackrf.c).

`npm run test:browser:high-rate` checks simulated HackRF Pro at 20 MSPS, tones at ±6 MHz, an 80 MB / two-second recording, full-rate replay, and the actual local WebSocket bridge at 20 MSPS. It uses generated IQ and does not claim physical HackRF Pro validation.
