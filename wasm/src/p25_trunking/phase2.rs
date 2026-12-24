//! Outbound 6 ksymbol/s H-DQPSK. The shared channelizer supplies 24 kHz IQ;
//! sdr-p25 owns ISCH framing, network descrambling, MAC/FEC and AMBE+2.
use p25::{
    phase2::{self, Phase2Framer, Scrambler},
    phase2_mac::{MacPdu, parse_vch_pdu},
    phase2_msg::MacMsg,
    phase2_vch::{self, FragmentYield, Phase2Vch},
    voice::P2VoicePipeline,
};
use std::collections::VecDeque;
use std::f64::consts::PI;

pub(super) struct Output {
    pub at: u64, // 24 kHz channel clock, start of the voice burst
    pub pcm: Vec<f32>,
    pub source: u32,
    pub encrypted: Option<bool>,
    pub ended: bool,
}

/// Fractional Gardner timing and differential carrier tracking. Differential
/// phase avoids an absolute constellation ambiguity; the slow decision-directed
/// loop removes residual carrier error without changing the hardware tuning.
struct Symbols {
    history: [[f64; 2]; 32],
    clock: u64,
    next: f64,
    period: f64,
    previous: [f64; 2],
    previous_at: f64,
    carrier: f64,
}
impl Symbols {
    fn new() -> Self {
        Self {
            history: [[0.; 2]; 32],
            clock: 0,
            next: 8.,
            period: 4.,
            previous: [0.; 2],
            previous_at: 4.,
            carrier: 0.,
        }
    }
    fn sample(&self, at: f64) -> [f64; 2] {
        let n = at.floor() as usize;
        let f = at.fract();
        std::array::from_fn(|i| {
            self.history[n % 32][i] * (1. - f) + self.history[(n + 1) % 32][i] * f
        })
    }
    fn push(&mut self, z: [f64; 2]) -> Option<u8> {
        self.history[self.clock as usize % 32] = z;
        self.clock += 1;
        if self.clock as f64 - 1. < self.next + 1. {
            return None;
        }
        let now = self.sample(self.next);
        let mid = self.sample((self.previous_at + self.next) * 0.5);
        let energy = now
            .iter()
            .chain(self.previous.iter())
            .map(|v| v * v)
            .sum::<f64>();
        let error = ((self.previous[0] - now[0]) * mid[0] + (self.previous[1] - now[1]) * mid[1])
            / energy.max(1e-10);
        let error = error.clamp(-1., 1.);
        self.period = (self.period + 0.00008 * error).clamp(3.996, 4.004);
        let d = [
            now[0] * self.previous[0] + now[1] * self.previous[1],
            now[1] * self.previous[0] - now[0] * self.previous[1],
        ];
        self.previous = now;
        self.previous_at = self.next;
        self.next += self.period + 0.03 * error;
        let angle = (d[1].atan2(d[0]) - self.carrier + PI).rem_euclid(2. * PI) - PI;
        let ideal = if angle >= 0. {
            if angle < PI / 2. {
                PI / 4.
            } else {
                3. * PI / 4.
            }
        } else if angle > -PI / 2. {
            -PI / 4.
        } else {
            -3. * PI / 4.
        };
        self.carrier = (self.carrier + 0.006 * (angle - ideal)).clamp(-0.5, 0.5);
        Some(phase2::quantize_phase(angle.to_degrees() as f32))
    }
}

pub(super) struct Decoder {
    symbols: Symbols,
    framer: Phase2Framer,
    vch: Phase2Vch,
    voice: P2VoicePipeline,
    seed: Option<u64>,
    sequence: Vec<u8>,
    slot: u8,
    talkgroup: u16,
    source: u32,
    encrypted: Option<bool>,
    nac: u16,
    ended: bool,
    output: Vec<Output>,
    group_clock: Option<(u32, i64)>,
    played: VecDeque<(i64, i64)>, // air position → presentation clock
    audio_end: Option<i64>,
}
impl Decoder {
    pub fn new(
        slot: u8,
        talkgroup: u16,
        source: u32,
        encrypted: Option<bool>,
        seed: Option<u64>,
    ) -> Self {
        let mut d = Self {
            symbols: Symbols::new(),
            framer: Phase2Framer::new(),
            vch: Phase2Vch::new(),
            voice: P2VoicePipeline::new(),
            seed: None,
            sequence: vec![],
            slot,
            talkgroup,
            source,
            encrypted,
            nac: 0,
            ended: false,
            output: vec![],
            group_clock: None,
            played: VecDeque::new(),
            audio_end: None,
        };
        d.set_seed(seed);
        d
    }
    pub fn set_seed(&mut self, seed: Option<u64>) {
        if seed == self.seed {
            return;
        }
        self.seed = seed;
        self.nac = seed.map_or(0, |s| (s & 0xfff) as u16);
        self.sequence = seed.map_or_else(Vec::new, |s| {
            let mut lfsr = Scrambler::new(s);
            (0..phase2::SCRAMBLE_SUPERFRAME_BITS)
                .map(|_| lfsr.next_bit())
                .collect()
        });
        self.vch = if seed.is_some() {
            Phase2Vch::with_scramble(self.sequence.clone())
        } else {
            Phase2Vch::new()
        };
        self.vch.live = true;
        self.voice.reset();
        self.group_clock = None;
        self.played.clear();
        self.audio_end = None;
    }
    pub fn grant(&mut self, source: u32, encrypted: Option<bool>) {
        if source != 0 {
            self.source = source;
        }
        if encrypted.is_some() {
            self.encrypted = encrypted;
        }
    }
    pub fn push(&mut self, z: [f64; 2]) {
        if self.ended {
            return;
        }
        if let Some(phase) = self.symbols.push(z) {
            let fragment = self
                .framer
                .push_symbol(phase2::dibit_from_phase(phase), phase);
            let early = self.framer.take_early();
            // Retro fragments precede the live fragment's partial slots.
            if let Some(f) = fragment {
                let y = self.vch.push_fragment(&f);
                self.harvest(y);
            }
            if let Some((f, ready)) = early {
                let y = self.vch.push_partial(&f, ready);
                self.harvest(y);
            }
        }
    }
    fn status(&mut self) {
        self.output.push(Output {
            at: 0,
            pcm: vec![],
            source: self.source,
            encrypted: self.encrypted,
            ended: self.ended,
        });
    }
    fn identity(&mut self, group: u16, source: u32, encrypted: Option<bool>) {
        // Never play a newly assigned talkgroup using an older grant's stream.
        if group != self.talkgroup {
            self.encrypted = None;
            self.ended = true;
        } else {
            self.source = source;
            if let Some(enc) = encrypted {
                self.encrypted = Some(enc);
            }
        }
        if self.encrypted != Some(false) {
            self.voice.reset();
        }
        self.status();
    }
    fn mac(&mut self, pdu: MacPdu) {
        match pdu {
            MacPdu::Ptt { sync, src, group } => self.identity(group, src, Some(!sync.is_clear())),
            MacPdu::EndPtt {
                color_code,
                src,
                group,
            } if color_code == self.nac && group == self.talkgroup => {
                self.source = src;
                self.ended = true;
                self.voice.reset();
                self.status();
            }
            MacPdu::Active(messages) | MacPdu::Idle(messages) | MacPdu::Hangtime(messages) => {
                for msg in messages {
                    if let MacMsg::GroupVoiceChannelUser {
                        svc, group, src, ..
                    } = msg.body
                    {
                        // A clear service flag alone is not encryption sync.
                        self.identity(group, src, svc.protected().then_some(true));
                    }
                }
            }
            _ => {}
        }
    }
    fn harvest(&mut self, y: FragmentYield) {
        for signal in y.signaling {
            if signal.lch != self.slot {
                continue;
            }
            // BBAC-A: the last ultraframe SACCH describes the inbound talker;
            // it must not relabel this outbound voice stream.
            if matches!(signal.duid, phase2::BurstType::Sacch { .. })
                && signal.ultraframe == Some(3)
            {
                continue;
            }
            if self.seed.is_none()
                && matches!(
                    signal.duid,
                    phase2::BurstType::Facch { scrambled: true }
                        | phase2::BurstType::Sacch { scrambled: true }
                        | phase2::BurstType::Lcch { scrambled: true }
                )
            {
                continue;
            }
            if let Some((bits, _)) = phase2_vch::descramble_signaling(
                &signal.dibits,
                signal.duid,
                signal.superframe_slot,
                &self.sequence,
            ) {
                if let Some((_, pdu)) = parse_vch_pdu(&bits) {
                    self.mac(pdu);
                }
            }
        }
        for sf in y.superframes {
            if sf.channel_number != self.slot || !sf.descrambled {
                continue;
            }
            if let Some(ess) = sf
                .ess()
                .filter(|e| e.rs_ok && e.sync != p25::frame::EncryptionSync::ZERO)
            {
                self.encrypted = Some(!ess.sync.is_clear());
                if self.encrypted != Some(false) {
                    self.voice.reset();
                }
                self.status();
            }
        }
        for burst in self.vch.take_live() {
            if burst.lch != self.slot
                || !burst.descrambled
                || self.encrypted != Some(false)
                || self.ended
            {
                continue;
            }
            // ISCH framer positions count 6 ksymbol/s, not the 24 kHz IQ clock.
            let heard = burst.at * 4;
            let placed = burst.first != phase2_vch::LiveBurst::UNPLACED;
            // Before the first 2V fixes cadence, the library emits voice on
            // arrival, then emits its placed copy later. Play short calls now,
            // and use that copy only to anchor the group clock, never twice.
            if let Some((_, at)) = self.played.iter().find(|(air, _)| *air == burst.at) {
                if placed {
                    self.group_clock = Some((burst.group, *at - burst.first as i64 * 480));
                }
                continue;
            }
            let first_offset = burst.first as i64 * 480;
            let base = match self.group_clock.filter(|_| placed) {
                Some((group, base)) if group == burst.group => base,
                Some((group, base))
                    if group + 1 == burst.group
                        && heard.abs_diff(base + 8640 + first_offset) < 4320 =>
                {
                    base + 8640
                }
                _ if !placed => self
                    .audio_end
                    .filter(|&end| heard.abs_diff(end) < 4320)
                    .unwrap_or(heard),
                _ => heard - first_offset,
            };
            if placed {
                self.group_clock = Some((burst.group, base));
            }
            let raw_at = if placed { base + first_offset } else { base };
            let mut pcm: Vec<f32> = burst
                .phase
                .iter()
                .flat_map(|phase| self.voice.render(Some(phase)).map(|s| s as f32 / 32768.))
                .collect();
            self.played.push_back((burst.at, raw_at));
            if self.played.len() > 64 {
                self.played.pop_front();
            }
            self.audio_end = Some(raw_at + pcm.len() as i64 * 3);
            // A mid-burst capture can have a negative framer origin. Trim only
            // the part before the capture rather than overlap the next burst.
            let trim = if raw_at < 0 {
                ((-raw_at + 2) / 3) as usize
            } else {
                0
            };
            pcm.drain(..trim.min(pcm.len()));
            let at = (raw_at + trim as i64 * 3).max(0) as u64;
            self.output.push(Output {
                at,
                pcm,
                source: self.source,
                encrypted: self.encrypted,
                ended: false,
            });
        }
    }
    pub fn take_output(&mut self) -> Vec<Output> {
        std::mem::take(&mut self.output)
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use p25::{ambe, fec};

    // Encode a valid half-rate tone, with independently chosen 1000/1500 Hz
    // identities on the two logical channels. Invert the public Annex S map.
    fn tone(id: u16) -> [u8; 36] {
        let u = [
            0xff2,
            (id << 4) | (id >> 4),
            ((id & 15) << 7) | (id >> 1),
            ((id & 1) << 13) | (id << 5),
        ];
        let c0 = fec::golay23_encode(u[0]);
        let c = [
            c0 << 1 | (c0.count_ones() & 1),
            fec::golay23_encode(u[1]) ^ {
                let mut pr = 16 * u[0] as u32;
                let mut m = 0;
                for _ in 0..23 {
                    pr = (173 * pr + 13849) & 65535;
                    m = m << 1 | pr >> 15;
                }
                m
            },
            u[2] as u32,
            u[3] as u32,
        ];
        let mut out = [0u8; 36];
        for j in 0..72 {
            let mut probe = [0u8; 36];
            probe[j / 2] = 1 << (1 - j % 2);
            let mapped = ambe::deinterleave(&probe);
            if mapped.iter().zip(c).any(|(&m, word)| m & word != 0) {
                out[j / 2] |= probe[j / 2];
            }
        }
        let decoded = ambe::decode_frame(&out);
        assert_eq!((decoded.eps0, decoded.eps1), (0, 0));
        assert_eq!(decoded.tone().unwrap().f1, id as f32 * 31.25);
        out
    }
    pub fn seed() -> u64 {
        phase2::scramble_seed(0xbee07, 0x40f, 0x40c)
    }
    pub fn air(encrypted: bool) -> Vec<u8> {
        let mut lfsr = Scrambler::new(seed());
        let seq: Vec<_> = (0..4320).map(|_| lfsr.next_bit()).collect();
        let alg = if encrypted { 0x84u128 } else { 0x80 };
        let info: Vec<_> = (0..16)
            .map(|i| ((alg << 88) >> (90 - 6 * i)) as u8 & 63)
            .collect();
        let mut rs = vec![0; 19];
        rs.extend(&info);
        let parity = fec::rs_encode(&rs, 28);
        let mut air = vec![];
        // Six standard BBAC-A I-ISCH codewords (loc 0,1,2 × LCH 0,1).
        let words: [[u64; 2]; 3] = [
            [0x184229d461, 0x1442f705ef],
            [0x1146a44f13, 0x1d467a9e9d],
            [0x1a4a2e239e, 0x164af0f210],
        ];
        let tones = [tone(32), tone(48)];
        for loc in 0..3 {
            for b in 0..4 {
                if b < 2 {
                    air.extend((0..20).map(|i| ((words[loc][b] >> (38 - 2 * i)) & 3) as u8));
                } else {
                    air.extend(phase2::SYNC_DIBITS);
                }
                let p = loc * 2 + b / 2;
                let duid = p25::phase2_in::duid_encode(if p < 4 {
                    0
                } else if p == 4 {
                    6
                } else {
                    15
                });
                let mut slot = [0u8; 160];
                if p < 5 {
                    for start in if p < 4 {
                        &[1, 38, 86, 123][..]
                    } else {
                        &[1, 38][..]
                    } {
                        slot[*start..*start + 36].copy_from_slice(&tones[b % 2]);
                    }
                    if p < 4 {
                        let bits = info[p * 4..p * 4 + 4]
                            .iter()
                            .fold(0u32, |a, &h| a << 6 | h as u32);
                        for j in 0..12 {
                            slot[74 + j] = ((bits >> (22 - 2 * j)) & 3) as u8;
                        }
                    } else {
                        for (j, d) in (74..122).chain(123..159).enumerate() {
                            slot[d] = (parity[27 - j / 3] >> (4 - 2 * (j % 3))) & 3;
                        }
                    }
                    let phase = slot.map(phase2::ideal_phase);
                    slot = phase2_vch::descramble_voice(&slot, &phase, (loc * 4 + b) as u8, &seq).0; // XOR is its own inverse
                }
                for (j, i) in [0, 37, 122, 159].into_iter().enumerate() {
                    slot[i] = (duid >> (6 - 2 * j)) & 3;
                }
                air.extend(slot);
            }
        }
        air
    }
    /// Raised-cosine shaped differential symbols at 24 kHz, with fractional
    /// symbol timing, sample-clock error and carrier offset. No decoder calls.
    pub fn waveform(air: &[u8], seconds: f64, offset: f64, ppm: f64, cfo: f64) -> Vec<[f64; 2]> {
        let count = (seconds * 24000.) as usize;
        let period = 4. * (1. + ppm * 1e-6);
        let mut symbols = vec![];
        let mut phase: f64 = 0.;
        for j in 0..(count as f64 / period) as usize + 40 {
            phase += [PI / 4., 3. * PI / 4., -PI / 4., -3. * PI / 4.][air[j % air.len()] as usize];
            symbols.push([phase.cos(), phase.sin()]);
        }
        (0..count)
            .map(|n| {
                let t = n as f64 / period + 10. + offset;
                let mut z = [0.; 2];
                for k in t.floor() as usize - 8..=t.floor() as usize + 8 {
                    let x = t - k as f64;
                    let sinc = if x.abs() < 1e-9 {
                        1.
                    } else {
                        (PI * x).sin() / (PI * x)
                    };
                    let beta = 0.2;
                    let denom = 1. - 4. * beta * beta * x * x;
                    let h = if denom.abs() < 1e-8 {
                        beta / 2. * (PI / (2. * beta)).sin()
                    } else {
                        sinc * (PI * beta * x).cos() / denom
                    };
                    for i in 0..2 {
                        z[i] += symbols[k][i] * h;
                    }
                }
                let angle = 2. * PI * cfo * n as f64 / 24000.;
                [
                    z[0] * angle.cos() - z[1] * angle.sin(),
                    z[0] * angle.sin() + z[1] * angle.cos(),
                ]
            })
            .collect()
    }
    #[test]
    fn shaped_iq_recovers_both_slots_and_continuous_audio_with_clock_and_carrier_error() {
        let air = air(false);
        for offset in [0., 0.33, 0.7] {
            let iq = waveform(&air, 2., offset, 35., 160.);
            for slot in 0..2 {
                let mut d = Decoder::new(slot, 6620 + slot as u16, 42, Some(false), Some(seed()));
                for z in &iq {
                    d.push(*z);
                }
                let out: Vec<_> = d
                    .take_output()
                    .into_iter()
                    .filter(|o| !o.pcm.is_empty())
                    .collect();
                assert!(
                    out.len() > 12,
                    "offset {offset} slot {slot}: {} bursts, {} fragments",
                    out.len(),
                    d.framer.fragments
                );
                assert!(
                    out.windows(2)
                        .all(|w| w[0].at + w[0].pcm.len() as u64 * 3 == w[1].at),
                    "overlap or gap: {:?}",
                    out.iter().map(|o| (o.at, o.pcm.len())).collect::<Vec<_>>()
                );
                let pcm: Vec<_> = out.iter().flat_map(|o| &o.pcm).copied().collect();
                let tone = 1000. + 500. * slot as f64;
                let power = |hz: f64| {
                    let (mut re, mut im) = (0., 0.);
                    for (n, &v) in pcm.iter().enumerate() {
                        let a = 2. * PI * hz * n as f64 / 8000.;
                        re += v as f64 * a.cos();
                        im += v as f64 * a.sin();
                    }
                    re * re + im * im
                };
                assert!(power(tone) > power(2500.) * 100., "wrong slot tone");
            }
        }
    }
    #[test]
    fn missing_network_and_encrypted_calls_do_not_produce_audio() {
        for (enc, seed) in [(false, None), (true, Some(seed()))] {
            let iq = waveform(&air(enc), 1.5, 0.2, 0., 0.);
            let mut d = Decoder::new(0, 6620, 42, None, seed);
            for z in iq {
                d.push(z);
            }
            assert!(d.take_output().iter().all(|o| o.pcm.is_empty()));
        }
    }
    #[test]
    fn symbol_clock_tracks_drift_over_a_long_call() {
        let iq = waveform(&air(false), 12., 0.33, 200., -200.);
        let mut d = Decoder::new(0, 6620, 42, Some(false), Some(seed()));
        for z in iq {
            d.push(z);
        }
        let samples: usize = d.take_output().iter().map(|o| o.pcm.len()).sum();
        assert!(
            samples > 8000 * 11,
            "only {} seconds of audio",
            samples as f64 / 8000.
        );
    }
    #[test]
    fn a_short_clear_call_plays_before_the_first_two_voice_burst() {
        let mut d = Decoder::new(0, 6620, 42, Some(false), Some(seed()));
        for z in waveform(&air(false), 0.18, 0.2, 0., 0.) {
            d.push(z);
        }
        assert!(d.take_output().iter().any(|o| !o.pcm.is_empty()));
    }
    #[test]
    fn only_crc_valid_mac_on_the_matching_slot_changes_identity_or_crypto() {
        fn signal(alg: u8, lch: u8, bad_crc: bool) -> phase2_vch::SignalingBurst {
            let mut bytes = [0u8; 18];
            bytes[0] = 0x20; // MAC_PTT
            bytes[10] = alg;
            bytes[15] = 42;
            bytes[16..18].copy_from_slice(&6620u16.to_be_bytes());
            let mut bits: Vec<u8> = bytes
                .into_iter()
                .flat_map(|b| (0..8).rev().map(move |k| b >> k & 1))
                .collect();
            let crc = fec::crc12(&bits) ^ u16::from(bad_crc);
            bits.extend((0..12).rev().map(|k| (crc >> k & 1) as u8));
            let info: Vec<u8> = bits
                .chunks(6)
                .map(|b| b.iter().fold(0, |v, &b| v << 1 | b))
                .collect();
            let mut data = vec![0; 9];
            data.extend(info);
            let rs = fec::rs_encode(&data, 28);
            for j in 0..19 {
                bits.extend((0..6).rev().map(|k| rs[27 - j] >> k & 1));
            }
            let mut dibits = [0; 160];
            let mut bits = bits.into_iter();
            for d in phase2_vch::FACCH_RANGES.iter().flat_map(|r| r.clone()) {
                dibits[d] = bits.next().unwrap() << 1 | bits.next().unwrap();
            }
            phase2_vch::SignalingBurst {
                superframe_slot: lch,
                lch,
                ultraframe: Some(0),
                superframe: 0,
                duid: phase2::BurstType::Facch { scrambled: false },
                dibits,
            }
        }
        let mut d = Decoder::new(0, 6620, 0, None, Some(seed()));
        for (alg, lch, bad, expected) in [
            (0x80, 1, false, None),
            (0x80, 0, true, None),
            (0x80, 0, false, Some(false)),
            (0x84, 0, false, Some(true)),
        ] {
            d.harvest(FragmentYield {
                superframes: vec![],
                signaling: vec![signal(alg, lch, bad)],
            });
            assert_eq!(d.encrypted, expected);
        }
        assert_eq!(d.source, 42);
        d.mac(MacPdu::EndPtt {
            color_code: 0x40d,
            src: 42,
            group: 6620,
        });
        assert!(!d.ended);
        d.mac(MacPdu::EndPtt {
            color_code: 0x40c,
            src: 42,
            group: 6620,
        });
        assert!(d.ended);
    }
}
