# IQ replay

Spectrum, GPS, AIS, DMR, GOES, ADS-B and the AM/NFM/WFM EAS/SAME panel share file selection,
metadata inspection and replay controls. Choose raw interleaved IQ and optionally
a SigMF sidecar. The selected files remain available when switching decoders in
the same page session. **Clear selected files** removes both handles. Closing or
refreshing the page clears them; no recording data is uploaded or stored in
browser settings. Only sequential bounded chunks are read during playback.

To reuse an IQ capture stored on this device, stop the receiver and open
**Library**. **Replay spectrum** loads the entire recorded band. Supported
decoders also have a replay button that selects the decoder and recorded
tuning. The IQ and SigMF files are available in the shared replay controls
afterward. **Export IQ** and **SigMF** download the two original files. The
library copy persists across reloads until deleted or site data is cleared.
**New note** creates an editable log entry with a link to that capture.

| View / decoder | Formats | Complex sample rate | Playback |
| --- | --- | --- | --- |
| Spectrum only | CU8, CS16 LE, CF32 LE | 48 kSPS–20 MSPS | 1× or fast |
| [GPS L1 C/A](gps.md) or [L2C](gps-l2c.md) | CU8, CS16 LE, CF32 LE | 2.046–8 MSPS | 1× or fast |
| AIS | CU8, CS16 LE, CF32 LE | 48 kSPS–20 MSPS; dual channel needs ≥96 kSPS | 1× or fast |
| [GOES HRIT / EMWIN](goes.md) | CU8, CS16 LE, CF32 LE, stereo IQ WAV | 1.5–6 MSPS | 1× or fast |
| [DMR voice and data](dmr.md) | CU8 | 2.4 MSPS | 1× or fast |
| ADS-B | CU8 | 2.4 MSPS | 1× or fast |
| AM/NFM/WFM through EAS/SAME | CU8 | 2.4 MSPS | 1× with audio playback |

For DMR audio, select normal speed and **Play audio**. Fast replay processes calls, packet data and positions silently. DMR reads `global["spectrum:dmr"].channelHz` and optional additional frequencies in `global["spectrum:dmr"].channels` for the current replay. Without this metadata the
decoder stays on its selected in-band frequency or falls back to the file
center. For timestamped IP capture export, supply a SigMF capture datetime
or an explicit UTC start time. Replay age follows the sample clock.

Select the GPS signal before opening a GPS recording. Its 2.046 MHz band must
fit inside the capture. Replay preserves live tuner settings and starts with
a fresh clock domain and empty navigation state.

Metadata supplies format/rate, and capture frequency/time when present; without
metadata use the explicit raw format/rate and current capture center. Set the
decoder frequency and channel width to the recorded signal. Replay cannot add
RF bandwidth missing from the recording. Changing decoder/settings while replay
is active is rejected; stop playback first. Incompatible formats/rates and
multiple/retuned captures are rejected, not silently resampled or truncated.

Supported SigMF datatypes are `cu8`, `ci16_le`, legacy `ci16` interpreted as
little-endian, and `cf32_le`, subject to the decoder table. Incomplete complex
samples, invalid capture entries and metadata exceeding 1 MiB are rejected.
Original metadata and fractional UTC timestamp precision are retained in the
worker input. GPS/AIS observation exports include that provenance. No computer
time is substituted for a supplied capture timestamp.

GOES fixes the decoder at 1694.1 MHz. Stereo IQ WAV supplies its own format and rate and uses the current receiver center. Select the WAV alone, without a SigMF sidecar.

Meteor retains its specialized chunked WAV/raw/SigMF reader, capture-time
Doppler correction, replay frequency bias, duration and reacquisition controls;
see [Meteor replay](meteor.md). Its controls remain separate from the fixed-
frequency reader. Other decoder families still need their own replay integration
and provenance checks before being offered here.

`npm run test:browser:replay` verifies an independently generated CF32 tone's
frequency against the actual 4 MSPS FFT, unchanged metadata, capture reuse across
Spectrum/GPS, explicit clearing, and layouts at 390/768/1440 pixels. Unit tests
exercise all three formats, fixed-rate metadata preservation and invalid inputs.
The release gate includes the shared-control browser check.
