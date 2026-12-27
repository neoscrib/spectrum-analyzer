//! Legacy GPS LNAV, IS-GPS-200N §20.3 and Table 20-XIV.
use super::cnav;
use serde::Serialize;
use std::{collections::VecDeque, f64::consts::PI};

// Source-data indexes (1 based) in the six published parity equations.
const PARITY: [&[u8]; 6] = [
    &[1, 2, 3, 5, 6, 10, 11, 12, 13, 14, 17, 18, 20, 23],
    &[2, 3, 4, 6, 7, 11, 12, 13, 14, 15, 18, 19, 21, 24],
    &[1, 3, 4, 5, 7, 8, 12, 13, 14, 15, 16, 19, 20, 22],
    &[2, 4, 5, 6, 8, 9, 13, 14, 15, 16, 17, 20, 21, 23],
    &[1, 3, 5, 6, 7, 9, 10, 14, 15, 16, 17, 18, 21, 22, 24],
    &[3, 5, 6, 8, 9, 10, 11, 13, 15, 19, 22, 23, 24],
];
pub fn parity(data: u32, previous: u8) -> u8 {
    PARITY.iter().enumerate().fold(0, |out, (i, indexes)| {
        let previous_bit = if [0, 2, 5].contains(&i) {
            previous >> 1
        } else {
            previous
        } & 1;
        let check = indexes
            .iter()
            .fold(previous_bit, |v, bit| v ^ ((data >> (24 - bit)) & 1) as u8);
        (out << 1) | check
    })
}
pub fn decode_word(transmitted: u32, previous: u8) -> Option<u32> {
    let data = (transmitted >> 6) ^ if previous & 1 != 0 { 0xff_ffff } else { 0 };
    (parity(data, previous) == (transmitted & 63) as u8).then_some(data)
}
pub fn field(word: u32, first: u32, count: u32) -> u32 {
    (word >> (25 - first - count)) & ((1u32 << count) - 1)
}
fn signed(value: u32, count: u32) -> f64 {
    ((value << (32 - count)) as i32 >> (32 - count)) as f64
}
fn scale(value: u32, count: u32, power: i32) -> f64 {
    signed(value, count) * 2f64.powi(power)
}
fn pair(a: u32, b: u32) -> u32 {
    ((a & 255) << 24) | b
}
pub fn week_era(short: i32, reference: Option<i32>, modulo: i32) -> i32 {
    reference.map_or(short, |week| {
        short + ((week - short) as f64 / modulo as f64).round() as i32 * modulo
    })
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NavFrame {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cnav: Option<cnav::Details>,
    pub prn: u8,
    pub id: u8,
    pub tow: f64,
    pub start_sample: f64,
    pub start_epoch: u64,
    pub polarity: i8,
    pub words: Vec<u32>,
    pub data: Vec<u32>,
    pub bits: String,
    pub parity_valid: bool,
    pub alert: bool,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ephemeris {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cnav: Option<cnav::Orbit>,
    pub cached: bool,
    pub sf1_tow: f64,
    pub prn: u8,
    pub week: i32,
    pub week_era_resolved: bool,
    pub health: u8,
    pub ura: u8,
    pub iode: u32,
    pub iodc: u32,
    pub toe: f64,
    pub toc: f64,
    pub sqrt_a: f64,
    pub e: f64,
    pub m0: f64,
    pub delta_n: f64,
    pub omega0: f64,
    pub inclination: f64,
    pub argument: f64,
    pub omega_dot: f64,
    pub inclination_dot: f64,
    pub cuc: f64,
    pub cus: f64,
    pub cic: f64,
    pub cis: f64,
    pub crc: f64,
    pub crs: f64,
    pub af0: f64,
    pub af1: f64,
    pub af2: f64,
    pub tgd: f64,
}
pub fn ephemeris(
    a: &NavFrame,
    b: &NavFrame,
    c: &NavFrame,
    reference: Option<i32>,
) -> Option<Ephemeris> {
    if a.id != 1
        || b.id != 2
        || c.id != 3
        || a.prn != b.prn
        || a.prn != c.prn
        || a.alert
        || b.alert
        || c.alert
    {
        return None;
    }
    let (x, y, z) = (&a.data, &b.data, &c.data);
    let iodc = (field(x[2], 23, 2) << 8) | field(x[7], 1, 8);
    let iode = field(y[2], 1, 8);
    if iode != field(z[9], 1, 8) || iodc & 255 != iode {
        return None;
    }
    let eph = Ephemeris {
        cnav: None,
        cached: false,
        sf1_tow: a.tow,
        prn: a.prn,
        week: week_era(field(x[2], 1, 10) as i32, reference, 1024),
        week_era_resolved: reference.is_some(),
        health: field(x[2], 17, 6) as u8,
        ura: field(x[2], 13, 4) as u8,
        iode,
        iodc,
        tgd: scale(field(x[6], 17, 8), 8, -31),
        toc: field(x[7], 9, 16) as f64 * 16.,
        af2: scale(field(x[8], 1, 8), 8, -55),
        af1: scale(field(x[8], 9, 16), 16, -43),
        af0: scale(field(x[9], 1, 22), 22, -31),
        crs: scale(field(y[2], 9, 16), 16, -5),
        delta_n: scale(field(y[3], 1, 16), 16, -43) * PI,
        m0: scale(pair(y[3], y[4]), 32, -31) * PI,
        cuc: scale(field(y[5], 1, 16), 16, -29),
        e: pair(y[5], y[6]) as f64 * 2f64.powi(-33),
        cus: scale(field(y[7], 1, 16), 16, -29),
        sqrt_a: pair(y[7], y[8]) as f64 * 2f64.powi(-19),
        toe: field(y[9], 1, 16) as f64 * 16.,
        cic: scale(field(z[2], 1, 16), 16, -29),
        omega0: scale(pair(z[2], z[3]), 32, -31) * PI,
        cis: scale(field(z[4], 1, 16), 16, -29),
        inclination: scale(pair(z[4], z[5]), 32, -31) * PI,
        crc: scale(field(z[6], 1, 16), 16, -5),
        argument: scale(pair(z[6], z[7]), 32, -31) * PI,
        omega_dot: scale(z[8], 24, -43) * PI,
        inclination_dot: scale(field(z[9], 9, 14), 14, -43) * PI,
    };
    (eph.sqrt_a > 5000.
        && eph.sqrt_a < 6000.
        && eph.e < 0.1
        && eph.toe < 604800.
        && eph.toc < 604800.
        && eph.ura < 15)
        .then_some(eph)
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
#[derive(Default)]
pub struct IonoUtc {
    pub iono_valid: bool,
    pub utc_valid: bool,
    pub a2: f64,
    pub alpha: [f64; 4],
    pub beta: [f64; 4],
    pub a0: f64,
    pub a1: f64,
    pub tot: f64,
    pub week: i32,
    pub leap_seconds: i32,
    pub leap_future: i32,
    pub leap_week: i32,
    pub leap_day: i32,
}
fn iono_utc(frame: &NavFrame, week: Option<i32>) -> Option<IonoUtc> {
    let w = &frame.data;
    if frame.id != 4 || field(w[2], 1, 2) != 1 || field(w[2], 3, 6) != 56 {
        return None;
    }
    let value = IonoUtc {
        iono_valid: true,
        utc_valid: true,
        a2: 0.,
        alpha: [
            scale(field(w[2], 9, 8), 8, -30),
            scale(field(w[2], 17, 8), 8, -27),
            scale(field(w[3], 1, 8), 8, -24),
            scale(field(w[3], 9, 8), 8, -24),
        ],
        beta: [
            scale(field(w[3], 17, 8), 8, 11),
            scale(field(w[4], 1, 8), 8, 14),
            scale(field(w[4], 9, 8), 8, 16),
            scale(field(w[4], 17, 8), 8, 16),
        ],
        a1: scale(w[5], 24, -50),
        a0: scale((w[6] << 8) | field(w[7], 1, 8), 32, -30),
        tot: field(w[7], 9, 8) as f64 * 4096.,
        week: week_era(field(w[7], 17, 8) as i32, week, 256),
        leap_seconds: signed(field(w[8], 1, 8), 8) as i32,
        leap_future: signed(field(w[9], 1, 8), 8) as i32,
        leap_week: week_era(field(w[8], 9, 8) as i32, week, 256),
        leap_day: field(w[8], 17, 8) as i32,
    };
    (value.leap_seconds.abs() <= 64
        && value.leap_future.abs() <= 64
        && value.tot < 604800.
        && (1..=7).contains(&value.leap_day))
    .then_some(value)
}
#[derive(Clone, Copy)]
struct Bit {
    value: u8,
    sample: f64,
    epoch: u64,
}
#[derive(Default)]
struct Trial {
    bits: VecDeque<Bit>,
}
#[derive(Clone, Copy)]
struct Millisecond {
    value: f64,
    sample: f64,
    epoch: u64,
}
pub struct Navigation {
    pub cnav: Option<Box<cnav::Cnav>>,
    pub frames: VecDeque<NavFrame>,
    pub valid: u32,
    pub rejected: u32,
    pub ephemeris: Option<Ephemeris>,
    pub iono: Option<IonoUtc>,
    pub selected: Option<usize>,
    pub anchor: Option<NavFrame>,
    pub week: Option<i32>,
    pub edge_confidence: f64,
    prn: u8,
    reference: Option<i32>,
    trials: [Trial; 20],
    milliseconds: VecDeque<Millisecond>,
    votes: [f64; 20],
    last: Option<f64>,
    parts: [Option<NavFrame>; 3],
}
pub(super) fn parse_cached(prn: u8, raw: &[u8; 300]) -> Option<NavFrame> {
    let bits = raw
        .iter()
        .map(|&value| Bit {
            value,
            sample: 0.,
            epoch: 0,
        })
        .collect();
    parse(prn, &bits)
}
fn parse(prn: u8, bits: &VecDeque<Bit>) -> Option<NavFrame> {
    if bits.len() != 300 {
        return None;
    }
    let prefix = bits.iter().take(8).fold(0u8, |out, b| (out << 1) | b.value);
    if prefix != 0x8b && prefix != 0x74 {
        return None;
    }
    for polarity in [0u8, 1] {
        for previous in 0..4 {
            let mut prev = previous;
            let mut data = Vec::with_capacity(10);
            let mut words = Vec::with_capacity(10);
            for word in 0..10 {
                let transmitted = bits
                    .iter()
                    .skip(word * 30)
                    .take(30)
                    .fold(0u32, |out, b| (out << 1) | (b.value ^ polarity) as u32);
                let Some(decoded) = decode_word(transmitted, prev) else {
                    break;
                };
                if word == 0 && decoded >> 16 != 0x8b {
                    break;
                }
                words.push(transmitted);
                data.push(decoded);
                prev = (transmitted & 3) as u8;
            }
            if data.len() != 10 {
                continue;
            }
            let count = field(data[1], 1, 17);
            let id = field(data[1], 20, 3) as u8;
            if count >= 100800 || !(1..=5).contains(&id) {
                continue;
            }
            return Some(NavFrame {
                cnav: None,
                prn,
                id,
                tow: (count as f64 * 6. - 6.).rem_euclid(604800.),
                start_sample: bits[0].sample,
                start_epoch: bits[0].epoch,
                polarity: if polarity == 0 { 1 } else { -1 },
                alert: field(data[1], 18, 1) != 0,
                words,
                data,
                bits: bits.iter().map(|b| char::from(b'0' + b.value)).collect(),
                parity_valid: true,
            });
        }
    }
    None
}
impl Navigation {
    pub fn new(prn: u8, reference: Option<i32>) -> Self {
        Self {
            prn,
            reference,
            cnav: None,
            frames: VecDeque::new(),
            valid: 0,
            rejected: 0,
            ephemeris: None,
            iono: None,
            selected: None,
            anchor: None,
            week: None,
            edge_confidence: 0.,
            trials: std::array::from_fn(|_| Trial::default()),
            milliseconds: VecDeque::new(),
            votes: [0.; 20],
            last: None,
            parts: std::array::from_fn(|_| None),
        }
    }
    pub fn push(&mut self, value: f64, sample: f64, epoch: u64, locked: bool) {
        if self.cnav.is_some() {
            self.push_cnav(value, sample, epoch, locked);
            return;
        }
        // Bit parity cannot resolve a +/-9 ms majority-vote ambiguity. Locate
        // actual sign transitions on C/A epoch boundaries before using TOW.
        self.votes.iter_mut().for_each(|v| *v *= 0.9995);
        if locked && self.last.is_some_and(|previous| previous * value < 0.) {
            self.votes[(epoch % 20) as usize] += 1.;
        }
        self.last = Some(value);
        self.milliseconds.push_back(Millisecond {
            value,
            sample,
            epoch,
        });
        if self.milliseconds.len() > 20 {
            self.milliseconds.pop_front();
        }
        if self.milliseconds.len() != 20 {
            return;
        }
        let front = self.milliseconds[0];
        let offset = (front.epoch % 20) as usize;
        let sum: f64 = self.milliseconds.iter().map(|m| m.value).sum();
        let trial = &mut self.trials[offset];
        trial.bits.push_back(Bit {
            value: u8::from(sum < 0.),
            sample: front.sample,
            epoch: front.epoch,
        });
        if trial.bits.len() > 300 {
            trial.bits.pop_front();
        }
        let (winner, largest) = self
            .votes
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(i, v)| (i, *v))
            .unwrap();
        let second = self
            .votes
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != winner)
            .map(|(_, v)| *v)
            .fold(0., f64::max);
        self.edge_confidence = largest / self.votes.iter().sum::<f64>().max(1e-12);
        if !locked
            || offset != winner
            || largest < 4.
            || largest < second * 1.7
            || self.edge_confidence < 0.18
        {
            return;
        }
        let prefix = trial
            .bits
            .iter()
            .take(8)
            .fold(0u8, |out, b| (out << 1) | b.value);
        if trial.bits.len() != 300 || (prefix != 0x8b && prefix != 0x74) {
            return;
        }
        let Some(frame) = parse(self.prn, &trial.bits) else {
            self.rejected += 1;
            return;
        };
        if let Some(previous) = &self.anchor {
            let elapsed = (frame.start_epoch - previous.start_epoch) as f64 * 0.001;
            let advance = (frame.tow - previous.tow).rem_euclid(604800.);
            if elapsed <= 0.
                || (elapsed - advance).abs() > 0.002
                || (previous.id as u32 - 1 + (advance / 6.).round() as u32) % 5 + 1
                    != frame.id as u32
            {
                self.rejected += 1;
                self.selected = None;
                self.anchor = None;
                return;
            }
            if frame.tow < previous.tow {
                self.week = self.week.map(|w| w + 1);
            }
        }
        self.selected = Some(offset);
        self.valid += 1;
        if frame.id == 1 {
            self.week = Some(week_era(
                field(frame.data[2], 1, 10) as i32,
                self.reference,
                1024,
            ));
        }
        if frame.id <= 3 {
            self.parts[frame.id as usize - 1] = Some(frame.clone());
        }
        if let [Some(a), Some(b), Some(c)] = &self.parts {
            self.ephemeris = ephemeris(a, b, c, self.reference);
        }
        if let Some(iono) = iono_utc(&frame, self.week.or(self.reference)) {
            self.iono = Some(iono);
        }
        self.anchor = Some(frame.clone());
        self.frames.push_back(frame);
        while self.frames.len() > 16 {
            self.frames.pop_front();
        }
    }
    fn push_cnav(&mut self, value: f64, sample: f64, epoch: u64, locked: bool) {
        // Do not coast on a stale timing anchor through a long data outage.
        if self
            .anchor
            .as_ref()
            .is_some_and(|last| epoch - last.start_epoch > 2400)
        {
            self.anchor = None;
            self.selected = None;
            self.edge_confidence = 0.;
            self.week = None;
            self.ephemeris = None;
            self.iono = None;
            self.cnav = Some(Box::default());
        }
        let decoder = self.cnav.as_mut().unwrap();
        let Some(mut f) = decoder.push(self.prn, value, sample, epoch) else {
            return;
        };
        let d = f.cnav.as_mut().unwrap();
        if let Some(last) = &self.anchor {
            let dt = (f.start_epoch - last.start_epoch) as f64 * 0.02;
            d.consistent &= dt > 0. && super::pvt::wrapped(f.tow - last.tow - dt).abs() < 0.001;
        }
        let week = if f.id == 10 {
            Some(week_era(
                cnav::get(f.bits.as_bytes(), 39, 13) as i32,
                self.reference,
                8192,
            ))
        } else {
            None
        };
        let rollover = self.anchor.as_ref().is_some_and(|prev| prev.tow > f.tow);
        let predicted = self.week.map(|w| w + i32::from(rollover));
        if let (Some(wn), Some(expected)) = (week, predicted) {
            d.consistent &= wn == expected;
        }
        if !d.crc_valid || !d.consistent || !locked {
            if d.crc_valid && !d.consistent {
                self.selected = None;
                self.anchor = None;
                self.week = None;
                self.ephemeris = None;
                self.iono = None;
                self.edge_confidence = 0.;
                **decoder = cnav::Cnav::default();
            }
            self.rejected += 1;
            decoder.rejected = Some(f);
            return;
        }
        self.week = week.or(predicted);
        self.ephemeris = decoder
            .broadcast(&f, self.week, &mut self.iono)
            .or_else(|| {
                self.ephemeris
                    .take()
                    .filter(|e| decoder.compatible(e, &f, self.week))
            });
        self.selected = Some((f.start_epoch % 2) as usize);
        self.edge_confidence = 1.;
        self.valid += 1;
        self.anchor = Some(f.clone());
        self.frames.push_back(f);
        if self.frames.len() > 16 {
            self.frames.pop_front();
        }
    }
    pub(super) fn broadcast_pages(&self) -> Option<Vec<&NavFrame>> {
        let eph = self.usable_ephemeris()?;
        if eph.health != 0 || eph.cached || !eph.week_era_resolved {
            return None;
        }
        if let Some(c) = &self.cnav {
            return c.cache_pages();
        }
        let [Some(a), Some(b), Some(c)] = &self.parts else {
            return None;
        };
        Some(vec![a, b, c])
    }
    pub fn raw_bits(&self) -> String {
        if let Some(c) = &self.cnav {
            return c.symbols.iter().map(|s| char::from(b'0' + s)).collect();
        }
        self.selected.map_or_else(String::new, |phase| {
            self.trials[phase]
                .bits
                .iter()
                .map(|b| char::from(b'0' + b.value))
                .collect()
        })
    }
    pub fn transmit_tow(&self, epoch: u64, phase: f64) -> Option<f64> {
        self.anchor.as_ref().map(|a| {
            (a.tow
                + (epoch - a.start_epoch) as f64 * if self.cnav.is_some() { 0.02 } else { 0.001 }
                + phase / 1_023_000.)
                .rem_euclid(604800.)
        })
    }
    pub fn transmit_week(&self, epoch: u64, phase: f64) -> Option<i32> {
        let anchor = self.anchor.as_ref()?;
        let time = anchor.tow
            + (epoch - anchor.start_epoch) as f64 * if self.cnav.is_some() { 0.02 } else { 0.001 }
            + phase / 1_023_000.;
        let week = self.week.or_else(|| {
            let eph = self.usable_ephemeris().filter(|e| e.cached)?;
            // A fresh time tag can precede the first live week number after
            // Saturday rollover. Resolve it relative to the saved SF1/MT10.
            Some(
                eph.week
                    + ((eph.sf1_tow + super::pvt::wrapped(anchor.tow - eph.sf1_tow)) / 604800.)
                        .floor() as i32,
            )
        })?;
        Some(week + (time / 604800.).floor() as i32)
    }
    pub fn usable_ephemeris(&self) -> Option<&Ephemeris> {
        let eph = self.ephemeris.as_ref()?;
        if self.cnav.is_some() {
            return Some(eph);
        }
        if eph.cached
            && self.anchor.as_ref().is_some_and(|a| {
                a.alert
                    || super::pvt::wrapped(a.tow - eph.sf1_tow).abs() > 7200.
                    || super::pvt::wrapped(a.tow - eph.toc).abs() > 7200.
                    || super::pvt::wrapped(a.tow - eph.toe).abs() > 7200.
                    || self.week.is_some_and(|week| {
                        ((week - eph.week) as f64 * 604800. + a.tow - eph.sf1_tow).abs() > 7200.
                    })
            })
        {
            return None;
        }
        if self.parts[0].as_ref().is_some_and(|f| {
            f.alert
                || field(f.data[2], 17, 6) != 0
                || ((field(f.data[2], 23, 2) << 8) | field(f.data[7], 1, 8)) != eph.iodc
        }) || self.parts[1]
            .as_ref()
            .is_some_and(|f| f.alert || field(f.data[2], 1, 8) != eph.iode)
            || self.parts[2]
                .as_ref()
                .is_some_and(|f| f.alert || field(f.data[9], 1, 8) != eph.iode)
        {
            return None;
        }
        Some(eph)
    }
    pub fn health(&self) -> Option<u8> {
        if let Some(c) = &self.cnav {
            return c
                .health
                .or_else(|| self.ephemeris.as_ref().map(|e| e.health));
        }
        self.parts[0]
            .as_ref()
            .map(|f| field(f.data[2], 17, 6) as u8)
            .or_else(|| self.ephemeris.as_ref().map(|e| e.health))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parity_detects_every_single_bit_error_and_handles_data_inversion() {
        // Independently encoded words use a different matrix representation
        // from the source-index equations in the receiver.
        let masks = [
            0xbb1f3480u32,
            0x5d8f9a40,
            0xaec7cd00,
            0x5763e680,
            0x6bb1f340,
            0x8b7a89c0,
        ];
        for previous in 0..4 {
            for data in [0x8b0000u32, 0x123456, 0xffa5c0, 0, 0xffffff] {
                let source = ((previous as u32) << 30) | (data << 6);
                let parity = masks.iter().fold(0u32, |v, mask| {
                    (v << 1) | ((source & mask).count_ones() & 1)
                });
                let word = ((data ^ if previous & 1 != 0 { 0xffffff } else { 0 }) << 6) | parity;
                assert_eq!(decode_word(word, previous), Some(data));
                for bit in 0..30 {
                    assert!(decode_word(word ^ (1 << bit), previous).is_none());
                }
            }
        }
    }
    #[test]
    fn week_era_is_explicitly_resolved_from_a_date_reference_only() {
        assert_eq!(week_era(155, None, 1024), 155);
        assert_eq!(week_era(155, Some(2203), 1024), 2203);
        assert_eq!(week_era(0, Some(2047), 1024), 2048);
    }
}
