# GOES HRIT / EMWIN

Spectrum receives the 1694.1 MHz digital downlink from a geostationary GOES satellite. The radio provides complex IQ. The worker recovers the data locally, including imagery, Emergency Managers Weather Information Network (EMWIN) messages and graphics, and Data Collection System (DCS) files. The installed app can run the decoder offline.

## First image

1. In **Decode as…** choose **GOES · HRIT / EMWIN**. The app sets the channel and receiver center to 1694.1 MHz. Use **2.4 MSPS** with an RTL-SDR.
2. Choose **Try GOES test signal**. Watch for **Frame lock**, two clusters in the BPSK plot, a simulated bulletin and a grayscale scan. The demo sends generated IQ through the receiver. Its pictures and bulletins are fictitious.
3. Use **Received image** to pin a scan or follow the latest one. **Loop scans** plays a snapshot of complete matching scans in time order. **Fit received rows** magnifies a partial strip. **Save PNG** always exports the full raster with gaps transparent. Use **Received files** to filter products, preview text or graphics and save individual files.
4. Stop the source before replaying or connecting to a receiver. Save any products you want to keep before retuning or starting a new session.

## Live reception

Use a fixed dish pointed at GOES East or West, an appropriate L-band feed, a filtered low-noise amplifier and a receiver covering 1694.1 MHz. Check [NOAA's station guidance](https://www.weather.gov/emwin/reception) for the receiving system. The decoder leaves bias power under hardware control. A 137 MHz Meteor-M antenna setup is designed for a different band. There is no pass countdown or TLE setup for GOES.

Connect the receiver and keep the full roughly 1.205 MHz wide signal inside the capture. The capture center can move independently of the fixed GOES channel. Display zoom affects the spectrum only. Start with enough gain to see the signal clearly without clipping. Adjust pointing and gain while watching these indicators.

- **Acquiring** means the decoder is still looking for a correctable frame. A stable link should show two horizontal constellation clusters and about 56.6 valid frames per second, including idle frames. A growing rejected count indicates failed frame candidates. Expand **Link diagnostics** for missing frames, discarded transfers and virtual channel counts.
- **Carrier offset** measures residual frequency error relative to the GOES channel. The acquisition search spans approximately ±120 kHz. The I/Q power contrast describes how strongly symbols concentrate on the in-phase axis. It is a relative indicator, without an SNR calibration.
- **Viterbi bit errors** compares hard decisions with re-encoded bits on the latest valid frame. **RS bytes corrected** counts successful Reed–Solomon repairs. A repaired frame can still deliver intact products. **CRC failures** counts space packets that failed validation.
- If frames arrive before any files, let reception continue. Joining an in-progress transfer can mean waiting for the next file header. A full image may take many segments. Missing compressed rows leave gaps in a scan, and damaged transfers are excluded from complete downloads.

For later decoding, use the existing IQ recorder. At 2.4 MSPS CU8, budget 4.8 MB per second, or about 288 MB per minute. The recorder stores the entire capture, independently of the display span.

## Replay

Open **Replay GOES IQ** inside the panel. Select interleaved CU8, little-endian CS16 or CF32 and optionally a single-capture SigMF sidecar. A stereo IQ WAV (I then Q, PCM8, PCM16 or float32) supplies its own rate and format. Use the recorded RF center for WAV and raw files without a sidecar. Supported rates are 1.5–6 MSPS. Check **Process as fast as possible** for offline processing, or leave it clear for paced replay. The live tuning settings survive replay.

The replay and test banners identify historical and simulated products. Treat weather information in a recording as historical, irrespective of how recently you replayed it.

## Receiver implementation

- `wasm/src/goes/` is a separate lazily loaded Rust module. It removes DC, translates the channel, applies a 64-phase root-raised-cosine matched filter (roll-off 0.30) and recovers timing at 927 ksymbols/s with a Gardner loop. A squared-symbol FFT and Costas loop acquire and track the carrier.
- A polarity-aware correlator finds the convolutionally encoded sync marker. A soft-decision rate 1/2, constraint length 7 Viterbi decoder, NRZ-M decoding, CCSDS derandomization and four interleaved dual-basis RS(255,223) codewords yield each 892-byte VCDU. Each codeword tolerates up to 16 erroneous bytes. The receiver retains state across IQ chunks and searches again after losing lock.
- `src/goes/assembler.ts` demultiplexes virtual channels, tracks frame and packet sequences, joins split packets and verifies CRC-16. `products.ts` interprets HRIT records and maps segments into scans. It handles 8-bit uncompressed or Rice-compressed grayscale images with one compressed line per packet. Downloadable image segments retain their HRIT headers followed by expanded pixels. The preview shows native channel intensity without geographic reprojection or color compositing.
- Single-member EMWIN ZIPs using stored or deflated data are checked for size and CRC-32. Unsupported or unverifiable ZIPs stay available as archives. GIF, JPEG and PNG products have browser previews. DCS and other binary payloads are downloadable without station-specific interpretation.
- The worker limits in-flight data to 64 transfers and 48 MiB of bodies. Individual rasters are limited to 32 Mi pixels and non-image payloads to 8 MiB. The viewer retains up to 16 scans (96 MiB of pixels) and 120 files (32 MiB of payloads) in memory, evicting older products first. Large PNG exports also depend on browser canvas limits.

See [NOAA HRIT documentation and example products](https://www.ospo.noaa.gov/operations/goes/hrit/), the [HRIT overview](https://noaasis.noaa.gov/pdf/HRIT_Overview.pdf), [goestools](https://github.com/pietern/goestools) and [dependency notices](../public/licenses/goes-NOTICE.txt).

## Verification

Run from the repository root with the checked-in WASM. For browser tests start `npm run dev` in another terminal. Override `CHROME_PATH` or `APP_URL` as needed.

```sh
npx vitest run src/goes/goes.test.ts
npm run test:browser:goes
npm run test:browser:goes-live
```

The tests exercise offset and noisy IQ, RS repairs and failure, loss and reacquisition, frame rollover, packet splits, missing lines, real libsz Rice bytes, ZIP integrity, worker buffer ownership, replay reset, image playback, downloads and mobile layout. The live check replaces only the RTL-SDR provider and clocks reads at 2.4 MSPS independently of decoder progress. Run it on the development server. For a short CU8 recording containing images and files, set `GOES_LIVE_IQ` to its path and `GOES_CENTER` to the center in MHz.

For an independent signal, download and extract [the GOES-17 HRIT+CDA sample from the Signal Identification Wiki](https://www.sigidwiki.com/wiki/File:GOES_HRIT%2BCDA.zip). Its WAV is a 2 MSPS capture. Use the following command with the actual file path.

```sh
GOES_CENTER=1693.8 GOES_17=1 GOES_IQ="/path/to/GOES17 HRIT+CDA.wav" npm run test:browser:goes
```

The approximately 11-second sample produced 618 valid frames, zero rejected frames, 409 CRC-valid packets, three EMWIN texts, two DCS files and 191 of 5,424 rows from a GOES-17 channel 8 scan. Resampling that capture to 2.4 MSPS CU8 reproduced the same counts in Chromium. The file ends before the rest of the image arrives. For other recordings, omit `GOES_17` and optionally supply `GOES_META` with the SigMF sidecar path. Set `GOES_PACED=1` for real-time replay of short recordings.

An additional controlled 2.4 MSPS test encoded NOAA sample products into generated IQ with a −30.8 kHz carrier error and three deliberate byte errors per frame. A GOES-16 channel 13 image was compressed with libsz 1.1.5. All 250,000 pixels matched the original after recovery, along with a text bulletin and a zipped radar graphic. These external captures and NOAA files are outside the application bundle. Physical dish reception remains a separate field check.
