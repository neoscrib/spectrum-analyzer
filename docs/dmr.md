# DMR voice, packet data and fleet tracking

## First reception

Choose **Decode as… → DMR · voice & data**. For a known signal, set a 2.4 MSPS CU8 source, put the 12.5 kHz channel inside the capture and set **Decoder frequency** to the actual carrier. Both TDMA slots share that carrier. You can move the receiver center away from the channel to avoid its DC artifact.

For a local demonstration choose **Try DMR test signal**. This generates interleaved 4FSK IQ at a 100 kHz offset. Select **Play audio** to hear simultaneous diagnostic tones at 1 kHz on slot 1 and 1.5 kHz on slot 2. A privacy-marked call on slot 2 follows, then a sequence of data packets. The loop repeats. The example radios are synthetic, as are their locations. The test needs no receiver, API, location permission or map tile server.

The decoder is receive-only. It sends no acknowledgments, queries or location requests to radios. It starts in conventional mode on one carrier. Motorola Capacity Plus following is optional. Tier III and Connect Plus grants are unsupported.

## Additional frequencies

Use this when you know several possible carriers and want to hear traffic without a site map.

1. Set **Decoder frequency** to one carrier. In **DMR voice & data**, open **Additional frequencies**.
2. Paste up to seven more frequencies in MHz, separated by commas, spaces or new lines. For example, with the decoder on 438.5000 MHz, enter `438.8000, 439.1250`. Duplicate entries and the tuned frequency count only once.
3. Choose **Apply frequencies** and **Play audio**. Applying starts a new session and saves the list locally. Clear the field and apply to return to a single channel.

Both slots on each frequency run in parallel. **Now Playing** and **Recent calls** identify calls by frequency and slot. Each slot has independent audio controls. Talkgroup listening rules and radio aliases still apply across all DMR frequencies. The protocol inspector and exports include the receiving frequency. Capacity Plus site detection uses only the primary channel, so unrelated sites cannot combine their control reports.

The entire 12.5 kHz channel must fit inside the receiver's usable capture. The summary counts the tuned frequency too. Expand the section to see skipped frequencies. Adjust the receiver center manually to bring them into range. Changing the display zoom has no effect. More active receivers use more processing time.

Enabling **Follow Capacity Plus** pauses this list. Turn following off and apply the channel plan to resume it. Both lists are saved separately. A discovery scan temporarily takes over the receiver.

## Capacity Plus trunk following

1. Tune **Decoder frequency** to a known downlink. The decoder looks for site status blocks, short link control, neighbor announcements and Motorola voice grants even when following is off. Look for **Detected**, the color code, the rest slot and, when broadcast, a site ID. Idle sites can transmit in short bursts.
2. Expand **Capacity Plus trunk following**. Enter each known repeater downlink in MHz. R1 carries logical slot numbers (LSNs) 1 and 2, R2 carries 3 and 4, through R8 with 15 and 16. Odd LSNs are timeslot 1. Use the site's numbering, which can differ from frequency order. Leave gaps in the map for unknown repeaters.
3. The **Use … for R…** shortcut suggests a mapping from the announced rest slot. Verify it before applying. For example, if a known rest carrier at 461.1500 MHz is carrying LSN 1, enter 461.1500 for R1. A transmitter can also announce the rest slot on another carrier. The LSN alone does not encode a frequency.
4. Choose the site's color code or leave it on Auto, enable **Follow Capacity Plus**, then **Apply channel plan**. If the tuned frequency is missing from the plan, the button offers to tune to the first mapped downlink on a controllable receiver. Applying starts a new session and saves the plan in this browser. Tuning an unmapped frequency pauses following and restores conventional reception. Return to a mapped downlink to resume.
5. Select **Play audio**. **Now Playing** labels each logical slot and highlights the rest channel. **Announced** means the status bitmap lists the destination. Audio requires a validated clear call, including a valid embedded grant for late entry. A radio target may also indicate data. Slot mixing and talkgroup listening preferences apply to following.

Each in-band repeater uses an independent channelizer and receiver in the same decoder worker. They share a capture clock and a single history. Additional repeaters increase CPU load. Use fewer carriers if reception falls behind. The rest history shows changes across calls and retunes. The protocol inspector and diagnostics retain the frequency of each received burst.

A live receiver holds a wanted clear call before moving to an out-of-band assignment or a new rest channel. It tries to fit the rest carrier and as many mapped channels as possible in one window. After 5.5 seconds without a confirmed control report it can search the other mapped windows. Auto color locks to the confirmed site's color for the session. A single receiver can miss calls outside its current window and the beginning of a transmission during a hop. Recording, IQ replay and sources without tuning control are limited to the current capture. The decoder never fills in missing downlinks from a license list.

### Discover channel plan

If you know the possible downlinks but need the repeater numbers, connect a tunable live receiver, expand **Capacity Plus trunk following** and select **Discover channel plan**. Finish any IQ recording first. Paste up to 32 downlinks for one site in MHz, separated by commas, spaces or lines. Remove any prefilled frequencies that belong to another site.

Select **Start scan**. Each window monitors up to eight carriers together, using the receiver’s usable bandwidth and the existing CPU or WebGPU filters. The timer counts settled IQ after each retune. For a quiet site, try several minutes per window during a busy period. **Stop scan** keeps partial results. Scanning interrupts listening and clears DMR session history. The receiver returns to the original tuning with the prior plan when the scan ends.

The cards show color codes (CC), site IDs when available, rest announcements and possible repeater numbers. Confidence describes the evidence for that particular downlink.

| Confidence | Evidence |
| --- | --- |
| High | At least two distinct decoded group calls matched an announced talkgroup and logical slot. |
| Medium | One matched call. Repeated bursts from that call count once. |
| Low | Repeated rest beacons only. An idle transmitter can point elsewhere. During traffic the decoder also requires a matching rest announcement on a second carrier. |
| Conflict | Multiple assignments disagree or multiple site IDs share a color code. Narrow the candidate list and scan again. |

A call match requires the same CC, a known timeslot, and a unique matching assignment within 800 ms of voice activity in the same capture window. Color codes can be reused across sites. Separate windows cannot establish simultaneous activity. A missing match can mean a quiet carrier, a missing rest channel, or insufficient reception.

Check the suggestions you trust and choose **Use selected mappings**. This fills the editable plan and color code below. Clear any conflicting draft entries before adding another mapping. Leave uncertain repeaters blank and review the plan before applying it.

## Listening to calls

- Select **Play audio** in **Decode as…**. **Now Playing** shows the destination, source radio, color code (CC), and status for each slot. If slot identity is unavailable, the two alternating phases stay separate and are labeled by phase. Use **Mute**, **Solo**, the volume sliders and left/center/right pan to mix calls. **Reset mix** leaves saved listening choices intact.
- **Recent calls** shows one row per call, up to 60 within the history and retention limits. Times are estimated UTC start times, or session offsets when a recording has no timestamp. Duration is the observed interval from the first recognized call information to the last burst. Select a radio ID to edit its local alias. The same label appears on the fleet map. A decoded over-the-air talker alias is shown separately.
- **Talkgroups & listening** lists recently heard groups and any configured IDs. Add an ID ahead of time or edit an alias and listen checkbox as calls arrive. By default all groups and individual calls are audible. Explicit group overrides take priority over the default. DMR preferences and labels are saved in this browser across channels, independently of P25. IDs may be reused by unrelated systems.
- Each call has independent AMBE+2 synthesis state. On late entry the decoder waits for valid embedded link control before forwarding voice. Recognized privacy indicators suppress audio. No keys are handled. A missing burst leaves a gap on the audio timeline. Packet inspection and location tracking continue while audio is paused or muted.
- Use normal speed and **Play audio** to hear a recording. Fast replay collects call history, packets and positions with audio synthesis disabled.

## Using the fleet view

- **Decoder settings** lets you enable application identification, enter optional receiver coordinates, change the stale and retention intervals and provide known network prefixes. Applying settings starts a new decoder session. Identification can be off while link decoding, transport inspection and IP capture continue.
- **Show map** mounts or removes the shared Leaflet tracking map independently of the decoder. The local grid works offline. Optional OpenStreetMap tiles request the visible area over the network. The receiver is gold and its rings are 1, 5 and 10 nautical miles. The map supports latitudes within ±85°. The table can also show valid positions outside that projection.
- Filter by radio ID, label, protocol or message. Select a marker or table row to inspect coordinates, altitude and timestamps. The two selections stay linked. Column headings sort. **Fit visible fleet** includes the receiver when configured. **Follow selected** keeps the selected device in view. Lines show retained fixes in receive order and break at the antimeridian. Arrows show reported course or direction. A dot means the heading is absent.
- **Save label** stores a local name by source radio ID in this browser. Submit a blank name to remove it. IDs can be reused by independent networks. The map groups reports within the active decoder session by the transmitting DMR source ID. A gateway relaying several devices under one ID can combine their tracks.
- Green indicates recent data. **Recent RX** means freshness is based on reception alone. Gray indicates stale or uncertain age. Default stale age is 60 seconds. An older transmitted UTC position can already be stale on arrival. Positions that go backwards in reported time are excluded from the current trail. LIP elapsed-time buckets use the conservative upper bound, including unknown age. No date is guessed for a time of day. A reported future time more than 60 seconds ahead of reception is flagged stale.
- There are two independent in-memory histories for RF events and normalized fixes. Each defaults to 256 records and 600 seconds. Limits are configurable from 16 to 1,024 records, with retention up to 86,400 seconds. Retained raw IP is additionally bounded to 1 MiB. When a device has no retained position it leaves the fleet. Replays use recording time and stop aging at EOF. Live positions continue aging after stop. History is never saved in localStorage.

## Inspecting the layers

The inspector normally follows the most recent packet. Select a row to inspect it, or use **Follow latest**. **Include RF bursts** also reveals intermediate headers, blocks, orphan blocks and other RF activity. Diagnostic fields show available metadata and accepted location information. Registration credentials and text contents are excluded from the inspector and diagnostic JSON.

1. **RF burst** gives receive time, channel, slot, color code, sync distance, corrected errors and burst type. A question mark marks an unresolved slot. Base-station CACH and direct-mode sync can supply slot identity. For unknown numbering, the receiver keeps the two timing phases separate.
2. **DMR data** shows the header format, Service Access Point (SAP), radio or group addressing, block count, fragment sequence number and send sequence number where present. The decoder supports confirmed and unconfirmed data, rates ½, ¾ and 1, Unified Data Transport (UDT), defined and raw short data and status/precoded headers. It reports responses, interruptions, unsupported formats, failed integrity checks, partial fragments and timeouts. **Verified** here describes the DMR layer. Always check the separate transport and application results.
3. **Transport** recognizes IP-based packet data (SAP 4) and compressed UDP/IPv4 (SAP 3). Other SAPs do not implicitly become IP. IPv4 version, length, flags and header checksum are checked. UDP lengths and nonzero checksums are checked. A checksum of zero is explicitly reported as absent. The decoder reassembles contiguous, non-overlapping IPv4 fragments with a known slot and 20-byte header. It rejects overlapping, oversized or conflicting fragments. IPv4 options in fragmented traffic and IPv6 are unsupported.
4. **Application** shows the selected protocol, confidence, evidence, supported message type and decoding limitations. A known port alone never establishes a protocol. A structural match without corroborating context can be probable. Matching frames at the same confidence are ambiguous. Unknown or malformed payloads remain unknown. Only confirmed, validated clear reports with a nonzero source and in-range coordinates can add a position.

### Supported applications

| Family | Recognition and supported messages |
| --- | --- |
| ETSI LIP | UDT LIP or UDP 5017 with valid PDU structure. Short and long location reports, encoded error and age where available, velocity, direction and supported WGS84 altitude codes. Arc regions are not treated as point fixes. |
| Motorola LRRP | MBXML document ID, length and tokens. Immediate, triggered and unsolicited reports support 2D/3D points and circles, optional time, speed and direction. UDP 4001 corroborates a match. A circle radius is kept distinct from a measured position error. |
| NMEA | ASCII RMC with valid fields and XOR checksum, including UDP 10110 and short data. Also binary short and specified long UDT NMEA. Invalid fixes do not update the map. Other sentence types and manufacturer-specific UDT variants are unsupported. |
| Hytera HDAP | Location Protocol service, opcode, length, checksum and end marker. Standard answers, condition reports and emergencies, including supported UDP 3003 traffic. No general Hytera service or proprietary link-layer decoding. |
| Motorola ARS | Length, control type and registration structure. UDP 4005 provides supporting evidence. Message type only. |
| Motorola TMS | Length, type, address and extension layout. UDP 4007 provides supporting evidence. Type and available sequence number only. |

The protocol registry in [applications.go](../wasm/dmr/applications.go) declares each parser's bearers, port and evidence rules. The inspector preserves protocol fields or supported location token bytes alongside normalized units. Partial date, elapsed-time, altitude reference and precision codes can carry information that has no exact normalized equivalent.

### Compressed addresses and ports

For uncompressed IP, addresses come from the packet. For compressed UDP/IPv4, a network operator can supply the first octet of the radio network and, if needed, the multicast group network. Leave unknown fields blank. The decoder combines the link IDs with configured prefixes for radio, peripheral (radio prefix plus one) and group destinations. Standard short port identifiers and inline extended ports are supported. Unknown identifiers or missing mappings prevent IP export. When the ports and application payload are available they can still be inspected. Reconstructed datagrams use the decompression rules including TTL 64 and computed header and UDP checksums. See [ETSI TS 102 361-3, section 7](https://www.etsi.org/deliver/etsi_ts/102300_102399/10236103/01.03.01_60/ts_10236103v010301p.pdf).

### Privacy and export

**Recent calls** labels calls using received signaling. The decoder does not verify encryption by examining the voice payload.

| Voice label | Evidence |
| --- | --- |
| Unencrypted | Voice frames received without a recognized privacy or protection indicator. |
| Privacy indicated | Privacy Indicator (PI) header or the Service Options privacy bit. |
| Protected | Link Control Protect Flag (PF) without an explicit privacy indicator. |
| Unsupported | Unsupported voice format or invalid Capacity Plus grant. |
| Header only | Call information received without usable voice frames or a known suppression reason. |

**Now Playing** shows the reason when audio is withheld and the playback state for clear calls. A privacy indication takes precedence over a protection flag. The decoder remembers all observed indicators for the call and withholds further audio even if a repeated header omits them. Hover over the voice status or open **Protocol inspector** and filter by radio ID, status or indicator. Enable **Include RF bursts** for clear voice frames.

The three counters count individual bursts, including packet data. A UDT Protect Flag or IPsec ESP packet counts as protected, an explicit NMEA encryption indicator counts as privacy indicated, and unsupported proprietary data headers and reserved data bits count as unsupported. The decoder skips these payloads. There is no key handling.

Exports include all retained records regardless of the current filters. Treat exports and raw recordings as sensitive.

- **Export diagnostics** produces a versioned JSON session summary, RF events, link and transport fields, recognition evidence, errors and normalized observations. Complete IP bodies are omitted.
- **Export IP PCAP** writes classic little-endian PCAP 2.4 with microsecond timestamps and LINKTYPE_RAW (101). It includes complete verified IPv4 datagrams, including supported reconstructed traffic, with no Ethernet header. It excludes incomplete, invalid and protected traffic. This explicit export includes the full IP payload and can contain sensitive application content. Inspect it with `tcpdump -nn -tt -r dmr.pcap` or Wireshark. An absolute capture time in PCAP range is required.
- **Export fleet GeoJSON** gives one Point per retained location observation in WGS84 longitude, latitude order. Properties include radio ID, optional local label, protocol, status, validation, frequency in Hz, slot, color, receive offset `at` in seconds, optional `receivedUTC` and independent transmitter `positionUTC`. Optional speed is in m/s, heading in degrees clockwise from north, altitude and radius in meters. Accuracy categories retain their stated bounds. Missing fields are omitted.

## Recording and replay

Record with the standard IQ controls. DMR adds `global["spectrum:dmr"].channelHz` to the SigMF metadata. When additional frequencies are in use, the same object includes `channels`, an array of up to seven frequencies in Hz. That list applies only during replay and leaves your saved frequencies and Capacity Plus map intact. Files with only `channelHz` use the local monitoring settings. **Replay DMR IQ** accepts interleaved unsigned 8-bit IQ at 2.4 MSPS with an optional single-capture SigMF sidecar. Without the extension, an in-band decoder frequency is preserved and an out-of-band one falls back to the file center. Without capture time, enter a known ISO UTC start ending in Z, or keep relative time and leave PCAP disabled. See [shared replay](replay.md).

Event time is the start of the burst that completes the record, relative to the IQ sample timeline. The live epoch estimates host receipt. These timestamps are not hardware-disciplined. The receiver corrects for the channel filter delay, drains that delay at EOF, and resets on a sample discontinuity. Normal and accelerated replay use sample positions for ordering, age and reassembly. Replay from a new recording starts with empty state.

## Pipeline and performance

The decoder worker loads the shared Rust `dsp_core` channelizer and separate Go `dmr.wasm` and Rust `dmr_voice_bg.wasm` modules only when the decoder runs. The 1,201-tap complex FIR mixes and decimates 2.4 MSPS by 50 to 48 kSPS. Only decimated complex float IQ crosses into the Go runtime. The [dmrgo RF and data packages](https://github.com/USA-RedDragon/dmrgo/tree/02ffc5d50f130112b7c23d8069a73af722186da4/v2) provide synchronization, burst parsing, error correction and packet integrity checks. [ETSI TS 102 361-1](https://www.etsi.org/deliver/etsi_ts/102300_102399/10236101/02.07.01_60/ts_10236101v020701p.pdf) describes the link layer. The [location guide](https://github.com/USA-RedDragon/dmrgo/blob/main/docs/guides/location.md) describes supported radio formats.

The voice path sends three 72-bit frames per clear voice burst through the AMBE+2 decoder shared with P25 Phase II. It resamples 8 kHz PCM onto the 48 kHz mixer timeline using the IQ sample clock. Only decoded audio and call metadata cross the worker boundary.

Per-slot packet assemblies are reset across color or RF stream changes and expire after 0.5 seconds of inactivity. Confirmed fragment chains enforce address, SAP, FSN sequence and size limits. IPv4 reassembly retains at most 32 datagrams, 128 pieces each, for up to 30 seconds. The worker batches snapshots about three times per RF second, with a wall-time throttle during fast replay. Leaflet reuses markers, labels and trail layers. Existing overload protection remains active.

If no positions appear, first check the burst counts, slot, channel offset and rejected or orphan blocks. Voice-only traffic, unsupported protocols, protected data and GPS reports without a fix will not populate the map. Try the synthetic test, reduce adjacent-channel interference, keep gain below clipping and verify the transmitter is sending supported data. Turn off the map or RF plots to reduce rendering load. The map grid works offline. Automatic classification can also be disabled.

## Building and testing

The generated module, matching Go runtime and synthetic burst fixtures ship in `src/dmr/`. Rebuild with Go 1.26.8. Dependency versions and checksums are in `wasm/dmr/go.mod` and `go.sum`. Licenses are in `public/licenses/dmrgo.txt` and `public/licenses/go-DMR.txt`.

```sh
npm run build:dmr
bash scripts/build-wasm.sh
cargo test --manifest-path wasm/Cargo.toml --no-default-features --features dmr-voice
npm run test:dmr
npx vitest run src/dmr
# With the Vite dev server running
npm run test:browser:dmr
# To regenerate the synthetic coded bursts after intentional fixture changes
(cd wasm/dmr && UPDATE_DMR_FIXTURE=1 go test -run 'TestFleet|TestVoice|TestCapacityFixture')
```

The native suite checks independent and combined privacy indicators, protection flags, unsupported formats, Motorola grants, late entry, site activity, coded bursts, corruption, padding, sequence gaps, protected traffic, fragmentation, transport, classifier ambiguity and malformed payloads. Reference records include an [AnyTone defined short data burst](https://github.com/USA-RedDragon/dmrgo/blob/02ffc5d50f130112b7c23d8069a73af722186da4/v2/layer2/packet/anytone_dd_test.go) and independent OK-DMR [LRRP](https://github.com/OK-DMR/ok-dmrlib/blob/e2d33d9c176c88937bf5c8b14108cb871688a5c7/okdmr/tests/dmrlib/motorola/test_lrrp.py) and [HDAP](https://github.com/OK-DMR/ok-dmrlib/blob/e2d33d9c176c88937bf5c8b14108cb871688a5c7/okdmr/tests/dmrlib/hytera/pdu/test_lp.py) vectors. The Capacity Plus browser test uses generated carriers and a simulated USB receiver. It checks simultaneous audio and solo controls without a map, skipped frequencies, switching to following, a rest move across capture windows, a return for announced traffic, retained calls and the phone layout. Browser tests compare arbitrary chunks with fixed-size chunks, replay generated SigMF through the real workers, exercise selection and exports, and invoke tcpdump when installed.

A separate playback check used dmrgo's [weak-signal XPR 8400 recording](https://github.com/USA-RedDragon/dmrgo/blob/02ffc5d50f130112b7c23d8069a73af722186da4/v2/cmd/dmrrf/testdata/xpr8400_bs_voice_weak.cu8). After resampling the 256 kSPS CU8 recording to the app's 2.4 MSPS input, the browser decoder matched the recorded call on slot 2, color code 7, talkgroup 9. It produced six 60 ms bursts with zero frames marked concealed. This short recording checks framing and audio output. It cannot establish speech intelligibility across different radios.

The automated checks use synthetic RF and published packet fixtures. Over-the-air sensitivity, real fleet profiles, weak signal behavior and mobile throughput still need field validation. The voice suite checks late entry, single-slot privacy changes, simultaneous voice and data, independent audio levels and panning, actual browser output frequencies, and matching call history on normal and accelerated replay.

