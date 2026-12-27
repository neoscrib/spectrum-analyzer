//! IS-GPS-200N §3.3.3.1.1 and §30. Continuous, unpunctured 171/133
//! convolutional code. Decode both possible symbol pair alignments. Carry
//! the first symbol's timestamp through traceback, never date a page by
//! when its CRC happens to pass.
use super::{
    nav::{Ephemeris, IonoUtc, NavFrame, week_era},
    pvt::wrapped,
};
use serde::Serialize;
use std::{collections::VecDeque, f64::consts::PI};

#[derive(Clone, Copy)]
struct Symbol {
    value: f32,
    sample: f64,
    epoch: u64,
}
#[derive(Clone, Copy)]
struct Pair {
    start: Symbol,
    raw: [u8; 2],
    bit: u8,
}
const DEPTH: usize = 36;
struct Decoder {
    scores: [f32; 64],
    paths: [u64; 64],
    pending: VecDeque<Pair>,
    bits: VecDeque<Pair>,
}
impl Default for Decoder {
    fn default() -> Self {
        Self {
            scores: [0.; 64],
            paths: [0; 64],
            pending: VecDeque::with_capacity(DEPTH),
            bits: VecDeque::with_capacity(301),
        }
    }
}
fn metric(reg: usize, a: f32, b: f32) -> f32 {
    let sign = |g: usize| {
        if (reg & g).count_ones() & 1 == 0 {
            1.
        } else {
            -1.
        }
    };
    a * sign(0x4f) + b * sign(0x6d)
}
impl Decoder {
    fn step(&mut self, a: Symbol, b: Symbol) -> Option<&VecDeque<Pair>> {
        let mut scores = [0.; 64];
        let mut paths = [0; 64];
        let mut best = 0;
        for state in 0..64 {
            let low = state / 2;
            let m = metric(state, a.value, b.value);
            let (u, v) = (self.scores[low] + m, self.scores[low + 32] - m);
            let from = if u >= v { low } else { low + 32 };
            scores[state] = u.max(v);
            paths[state] = (self.paths[from] << 1) | (state as u64 & 1);
            if scores[state] > scores[best] {
                best = state
            }
        }
        self.paths = paths;
        self.scores = scores.map(|s| s - scores[best]);
        self.pending.push_back(Pair {
            start: a,
            raw: [u8::from(a.value < 0.), u8::from(b.value < 0.)],
            bit: 0,
        });
        if self.pending.len() < DEPTH {
            return None;
        }
        let mut pair = self.pending.pop_front().unwrap();
        pair.bit = ((self.paths[best] >> (DEPTH - 1)) & 1) as u8;
        self.bits.push_back(pair);
        if self.bits.len() > 300 {
            self.bits.pop_front();
        }
        (self.bits.len() == 300).then_some(&self.bits)
    }
}
pub(super) fn crc24q(bits: &[u8]) -> u32 {
    let mut r = 0;
    for &b in bits {
        let feedback = (r >> 23) ^ b as u32;
        r = (r << 1) & 0xffffff;
        if feedback != 0 {
            r ^= 0x864cfb
        }
    }
    r
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    pub symbols: String,
    pub crc_valid: bool,
    pub consistent: bool,
    pub next_tow_count: u32,
}
#[derive(Default)]
pub struct Cnav {
    previous: Option<Symbol>,
    decoders: [Decoder; 2],
    pub symbols: VecDeque<u8>,
    pub rejected: Option<NavFrame>,
    ten: Option<NavFrame>,
    eleven: Option<NavFrame>,
    clock: Option<NavFrame>,
    delay: Option<NavFrame>,
    pub health: Option<u8>,
}
impl Cnav {
    pub fn push(&mut self, prn: u8, prompt: f64, sample: f64, epoch: u64) -> Option<NavFrame> {
        let s = Symbol {
            value: prompt as f32,
            sample,
            epoch,
        };
        self.symbols.push_back(u8::from(prompt < 0.));
        if self.symbols.len() > 1200 {
            self.symbols.pop_front();
        }
        let prev = self.previous.replace(s)?;
        let buf = self.decoders[(epoch % 2) as usize].step(prev, s)?;
        let prefix = buf
            .iter()
            .take(14)
            .fold(0u16, |v, p| (v << 1) | p.bit as u16);
        let normal = (0x8b << 6) | prn as u16;
        if prn > 63 || (prefix != normal && prefix != (normal ^ 0x3fff)) {
            return None;
        }
        let inv = u8::from(prefix != normal);
        let mut bits = [0u8; 300];
        for (b, p) in bits.iter_mut().zip(buf) {
            *b = p.bit ^ inv;
        }
        let mut frame = Self::parse(prn, &bits)?;
        frame.start_sample = buf[0].start.sample;
        frame.start_epoch = buf[0].start.epoch;
        frame.polarity = if inv == 0 { 1 } else { -1 };
        frame.cnav.as_mut()?.symbols = buf
            .iter()
            .flat_map(|p| p.raw)
            .map(|b| char::from(b'0' + b))
            .collect();
        Some(frame)
    }
    // The same canonical (de-inverted) message is checked on RF and on
    // restore. Stored pages never enter the symbol decoder or timing history.
    pub(super) fn parse(prn: u8, bits: &[u8]) -> Option<NavFrame> {
        if bits.len() != 300 || get(bits, 1, 8) != 0x8b || get(bits, 9, 6) != prn as u64 {
            return None;
        }
        let count = get(bits, 21, 17) as u32;
        Some(NavFrame {
            prn,
            id: get(bits, 15, 6) as u8,
            tow: (count as f64 * 6. - 12.).rem_euclid(604800.),
            start_sample: 0.,
            start_epoch: 0,
            polarity: 1,
            alert: bits[37] != 0,
            words: vec![],
            data: vec![],
            bits: bits.iter().map(|b| char::from(b'0' + b)).collect(),
            parity_valid: false,
            cnav: Some(Details {
                symbols: String::new(),
                crc_valid: crc24q(bits) == 0,
                consistent: count < 100800 && count.is_multiple_of(2),
                next_tow_count: count,
            }),
        })
    }
    pub(super) fn cache_pages(&self) -> Option<Vec<&NavFrame>> {
        let clock = self.clock.as_ref()?;
        let mut pages = vec![
            self.ten.as_ref()?,
            self.eleven.as_ref()?,
            self.delay.as_ref()?,
        ];
        if clock.id != 30 {
            pages.push(clock);
        }
        Some(pages)
    }

    // Use the saved solution only until we have all the new pages. Never
    // paper over a failed broadcast validation with the previous solution.
    pub(super) fn compatible(&self, eph: &Ephemeris, f: &NavFrame, week: Option<i32>) -> bool {
        let Some(orbit) = &eph.cnav else { return false };
        if !eph.cached || f.alert || self.cache_pages().is_some() {
            return false;
        }
        let age = week.map_or_else(
            || wrapped(f.tow - eph.sf1_tow),
            |w| (w - eph.week) as f64 * 604800. + f.tow - eph.sf1_tow,
        );
        if age.abs() > 7200. || wrapped(f.tow - eph.toe).abs() > 5400. {
            return false;
        }
        let b = f.bits.as_bytes();
        let seconds = |i| get(b, i, 11) as f64 * 300.;
        match f.id {
            10 => {
                self.health == Some(0)
                    && seconds(71) == eph.toe
                    && seconds(55) == orbit.top
                    && signed(b, 66, 5, 0) != 15.
            }
            11 => seconds(39) == eph.toe,
            30..=37 => {
                seconds(61) == eph.toc
                    && seconds(39) == orbit.top
                    && signed(b, 50, 5, 0) != 15.
                    && (f.id != 30
                        || (signed(b, 128, 13, -35) == eph.tgd
                            && signed(b, 154, 13, -35) == orbit.isc_l2c))
            }
            _ => true,
        }
    }
    pub fn broadcast(
        &mut self,
        f: &NavFrame,
        week: Option<i32>,
        model: &mut Option<IonoUtc>,
    ) -> Option<Ephemeris> {
        if f.alert {
            self.ten = None;
            self.eleven = None;
            self.clock = None;
            self.delay = None;
            self.health = None;
            return None;
        }
        let b = f.bits.as_bytes();
        match f.id {
            10 => {
                self.health = Some(get(b, 53, 1) as u8);
                self.ten = Some(f.clone());
            }
            11 => self.eleven = Some(f.clone()),
            30..=37 => {
                self.clock = Some(f.clone());
                if f.id == 30 {
                    self.delay = Some(f.clone());
                    let m = model.get_or_insert_with(IonoUtc::default);
                    m.alpha =
                        std::array::from_fn(|i| signed(b, 193 + i * 8, 8, [-30, -27, -24, -24][i]));
                    m.beta =
                        std::array::from_fn(|i| signed(b, 225 + i * 8, 8, [11, 14, 16, 16][i]));
                    m.iono_valid = true;
                }
                if f.id == 33 {
                    let dn = get(b, 214, 4) as i32;
                    let tot = get(b, 172, 16) as f64 * 16.;
                    let now = signed(b, 164, 8, 0) as i32;
                    let future = signed(b, 218, 8, 0) as i32;
                    if (1..=7).contains(&dn)
                        && tot < 604800.
                        && now.abs() <= 64
                        && future.abs() <= 64
                    {
                        let m = model.get_or_insert_with(IonoUtc::default);
                        m.a0 = signed(b, 128, 16, -35);
                        m.a1 = signed(b, 144, 13, -51);
                        m.a2 = signed(b, 157, 7, -68);
                        m.tot = tot;
                        m.week = week_era(get(b, 188, 13) as i32, week, 8192);
                        m.leap_week = week_era(get(b, 201, 13) as i32, week, 8192);
                        m.leap_day = dn;
                        m.leap_seconds = now;
                        m.leap_future = future;
                        m.utc_valid = true;
                    }
                }
            }
            _ => {}
        }
        // Same toe in both orbit messages and toc in the clock message is
        // mandatory at an upload cutover. Keep the independent MT30 signal biases.
        let first = self.ten.as_ref()?;
        let second = self.eleven.as_ref()?;
        let clock = self.clock.as_ref()?;
        let delay = self.delay.as_ref()?;
        if [first, second, clock, delay]
            .iter()
            .any(|m| wrapped(f.tow - m.tow).abs() > 7200.)
        {
            return None;
        }
        let x = first.bits.as_bytes();
        let y = second.bits.as_bytes();
        let c = clock.bits.as_bytes();
        let d = delay.bits.as_bytes();
        let toe = get(x, 71, 11);
        let top = get(x, 55, 11);
        let ura = signed(x, 66, 5, 0) as i8;
        let ned = signed(c, 50, 5, 0) as i8;
        if toe != get(y, 39, 11)
            || toe != get(c, 61, 11)
            || top != get(c, 39, 11)
            || toe >= 2016
            || top >= 2016
            || ura == 15
            || ned == 15
            || self.health != Some(0)
        {
            return None;
        }
        let toe = toe as f64 * 300.;
        if wrapped(f.tow - toe).abs() > 5400. {
            return None;
        }
        let correction = |i| (get(d, i, 13) != 4096).then(|| signed(d, i, 13, -35));
        let tgd = correction(128)?;
        let isc = correction(154)?;
        let params = Orbit {
            a_dot: signed(x, 108, 25, -21),
            delta_n_dot: signed(x, 150, 23, -57) * PI,
            isc_l2c: isc,
            integrity: get(x, 272, 1) != 0,
            phasing: get(x, 273, 1) != 0,
            top: top as f64 * 300.,
            ura_ed: ura,
            ura_ned: ned,
            health_bits: get(x, 52, 3) as u8,
        };
        let e = Ephemeris {
            prn: f.prn,
            cached: false,
            week: week?,
            week_era_resolved: true,
            sf1_tow: first.tow,
            health: 0,
            ura: ura.max(ned).max(0) as u8,
            iode: 0,
            iodc: 0,
            toe,
            toc: toe,
            sqrt_a: (26_559_710. + signed(x, 82, 26, -9)).sqrt(),
            delta_n: signed(x, 133, 17, -44) * PI,
            m0: signed(x, 173, 33, -32) * PI,
            e: get(x, 206, 33) as f64 * 2f64.powi(-34),
            argument: signed(x, 239, 33, -32) * PI,
            omega0: signed(y, 50, 33, -32) * PI,
            inclination: signed(y, 83, 33, -32) * PI,
            omega_dot: (-2.6e-9 + signed(y, 116, 17, -44)) * PI,
            inclination_dot: signed(y, 133, 15, -44) * PI,
            cis: signed(y, 148, 16, -30),
            cic: signed(y, 164, 16, -30),
            crs: signed(y, 180, 24, -8),
            crc: signed(y, 204, 24, -8),
            cus: signed(y, 228, 21, -30),
            cuc: signed(y, 249, 21, -30),
            af0: signed(c, 72, 26, -35),
            af1: signed(c, 98, 20, -48),
            af2: signed(c, 118, 10, -60),
            tgd,
            cnav: Some(params),
        };
        (e.e < 0.1 && e.inclination > 0.5 && e.inclination < 1.5).then_some(e)
    }
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Orbit {
    pub a_dot: f64,
    pub delta_n_dot: f64,
    pub isc_l2c: f64,
    pub top: f64,
    pub integrity: bool,
    pub phasing: bool,
    pub ura_ed: i8,
    pub ura_ned: i8,
    pub health_bits: u8,
}
// One-based, MSB-first fields. Both binary chips and ASCII bit strings
// have the data bit in bit zero.
pub fn get(b: &[u8], first: usize, size: usize) -> u64 {
    b[first - 1..first - 1 + size]
        .iter()
        .fold(0, |x, y| x << 1 | (y & 1) as u64)
}
fn signed(b: &[u8], first: usize, size: usize, power: i32) -> f64 {
    let shift = 64 - size;
    ((get(b, first, size) << shift) as i64 >> shift) as f64 * 2f64.powi(power)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gps::{nav::Navigation, pvt};

    // G01 L2 CNAV broadcast pages and expected parameters in GNSSTk
    // 55ea334, core/tests/NewNav/{CNavTestDataDef.hpp,PNBGPSCNavDataFactory_T.cpp}.
    const PAGES: [&str; 3] = [
        "8B04A1C2110184240099007726DFFD06C2B03800727D755854B824E9119076616618606303A",
        "8B04B1C220993694994A49F20ED4609DA079400F6015DFF0224015EEE02E43FF20E7C9CE3FE",
        "8B05E1C230246CF265F190CBFFA6E8000C0FFA7E501BA0E10502FFFE2805FFF80C142A67D56",
    ];
    fn unpack(hex: &str) -> Vec<u8> {
        hex.chars()
            .flat_map(|c| {
                (0..4)
                    .rev()
                    .map(move |j| ((c.to_digit(16).unwrap() >> j) & 1) as u8)
            })
            .collect()
    }
    fn set(page: &mut [u8], first: usize, len: usize, v: u32) {
        for i in 0..len {
            page[first - 1 + i] = ((v >> (len - i - 1)) & 1) as u8;
        }
        let crc = crc24q(&page[..276]);
        for i in 0..24 {
            page[276 + i] = ((crc >> (23 - i)) & 1) as u8;
        }
    }
    fn receive(prn: u8, pages: Vec<Vec<u8>>, invert: bool, slip: bool) -> Navigation {
        receive_seeded(prn, pages, invert, slip, None)
    }
    fn receive_seeded(
        prn: u8,
        pages: Vec<Vec<u8>>,
        invert: bool,
        slip: bool,
        seed: Option<Ephemeris>,
    ) -> Navigation {
        let mut nav = Navigation::new(prn, None);
        nav.ephemeris = seed;
        nav.cnav = Some(Box::default());
        // Arbitrary initial encoder state, odd/even pair boundaries and occasional
        // symbol errors. Encode MSB first with the published octal generators.
        let mut reg = 0x3du8;
        let mut epoch = 0;
        if slip {
            nav.push(1., 0., 0, true);
            epoch += 1;
        }
        for bit in pages.into_iter().flatten().chain([0u8; 40]) {
            reg = (reg >> 1) | (bit << 6);
            for g in [0o171u8, 0o133] {
                let one = (reg & g).count_ones() % 2 == 1;
                let sample = epoch as f64 * 48_000. + 0.375;
                let s = if one ^ invert ^ (epoch % 157 == 79) {
                    -1.
                } else {
                    1.
                };
                nav.push(s, sample, epoch, true);
                epoch += 1;
            }
        }
        nav
    }
    #[test]
    fn warm_start_requires_live_timing_and_yields_to_live_data() {
        use crate::gps::{Config, GpsReceiver, Signal, cache};
        let config = Config {
            signal: Signal::L2c,
            approximate_week: Some(2060),
            prns: vec![2, 1],
            coherent_ms: 20,
            noncoherent: 1,
            doppler_step_hz: 25.,
            ..Default::default()
        };
        let now = (315964800. + 2060. * 604800. + 86460.) * 1000.;
        let restore = |pages: &[String], offset: f64| {
            let mut rx = GpsReceiver::build(config.clone(), 2_400_000., 0., 0).unwrap();
            let json = serde_json::json!({"1":pages,"2":pages}).to_string();
            rx.restore_ephemerides(&json, now + offset * 1000., None);
            // Identical bytes must not validate for another PRN.
            assert!(!rx.ephemerides.contains_key(&2));
            assert!(rx.channels.is_empty() && rx.history.is_empty() && rx.iono.is_none());
            rx.update_position();
            assert!(rx.clock_epoch.is_none() && rx.fix.is_none());
            rx.ephemerides.remove(&1)
        };
        let full = PAGES.map(unpack);
        let raw = cache::encode(&receive(1, full.to_vec(), true, true)).unwrap();
        assert_eq!(raw, PAGES);
        let saved = restore(&raw, 0.).unwrap();
        assert!(saved.cached && saved.cnav.is_some());
        for offset in [-180., 7201., 604800.] {
            assert!(restore(&raw, offset).is_none());
        }
        let mut bad = raw.clone();
        bad[1].replace_range(70..71, "0");
        assert!(restore(&bad, 0.).is_none());
        bad.swap(0, 2);
        assert!(restore(&bad, 0.).is_none());
        let mut pages = full.to_vec();
        let mut extra = full[2].clone();
        set(&mut extra, 15, 6, 31);
        set(&mut extra, 21, 17, 14408);
        pages.push(extra.clone());
        let updated = cache::encode(&receive(1, pages, false, false)).unwrap();
        assert_eq!(updated.len(), 4);
        assert!(restore(&updated, 0.).is_some());

        let restart = |messages| receive_seeded(1, messages, false, false, Some(saved.clone()));
        let partial = restart(vec![extra]);
        assert!(partial.usable_ephemeris().unwrap().cached);
        assert_eq!(partial.transmit_week(600, 0.), Some(2060));
        assert_eq!(partial.transmit_tow(600, 0.), Some(86448.));
        assert!(cache::encode(&partial).is_none());
        let live = restart(full.to_vec());
        assert!(!live.usable_ephemeris().unwrap().cached);
        assert_eq!(cache::encode(&live).unwrap(), raw);
        for (page, first, size, value) in [
            (0, 53, 1, 1),
            (0, 39, 13, 2061),
            (1, 39, 11, 305),
            (1, 38, 1, 1),
            (2, 61, 11, 301),
            (2, 154, 13, 4096),
        ] {
            let mut changed = full[page].clone();
            set(&mut changed, first, size, value);
            assert!(restart(vec![changed.clone()]).usable_ephemeris().is_none());
            let mut changed_pages = raw.clone();
            changed_pages[page] = changed
                .as_chunks::<4>()
                .0
                .iter()
                .map(|chunk| {
                    let v = chunk.iter().fold(0, |n, &b| n << 1 | u32::from(b));
                    char::from_digit(v, 16).unwrap()
                })
                .collect();
            assert!(restore(&changed_pages, 0.).is_none());
        }
    }
    #[test]
    fn continuous_fec_time_and_orbit() {
        assert_eq!(crc24q(&unpack("313233343536373839")), 0xcde703);
        for invert in [true, false] {
            for slip in [true, false] {
                let mut nav = receive(1, PAGES.map(unpack).to_vec(), invert, slip);
                assert_eq!((nav.valid, nav.rejected, nav.week), (3, 0, Some(2060)));
                for (i, m) in nav.frames.iter().enumerate() {
                    assert_eq!(m.start_epoch, 600 * i as u64 + u64::from(slip));
                    assert_eq!(m.start_sample, m.start_epoch as f64 * 48000. + 0.375);
                    assert_eq!(m.polarity, if invert { -1 } else { 1 });
                    assert_eq!(m.tow, 86400. + 12. * i as f64);
                    let d = m.cnav.as_ref().unwrap();
                    assert!(d.consistent && d.crc_valid && d.symbols.len() == 600);
                    assert!(m.bits.bytes().map(|b| b - b'0').eq(unpack(PAGES[i])));
                }
                let e = nav.usable_ephemeris().unwrap();
                let orbit = e.cnav.as_ref().unwrap();
                assert_eq!((e.toe, e.toc, e.week, e.health), (91800., 91800., 2060, 0));
                assert_eq!((orbit.health_bits, orbit.ura_ed, orbit.ura_ned), (1, 0, -5));
                assert!(!orbit.integrity && !orbit.phasing);
                assert_eq!(e.sqrt_a, 26560186.60546875f64.sqrt());
                assert_eq!(orbit.a_dot, -0.0058078765869140625);
                assert!((orbit.delta_n_dot - 3.99142951e-14).abs() < 1e-22);
                assert!((e.m0 + 0.9980922040322603).abs() < 1e-13);
                assert!((e.omega0 - 2.6792122624362644).abs() < 1e-13);
                assert!((e.inclination - 0.9764009866317033).abs() < 1e-13);
                assert_eq!(e.crc, 175.46484375);
                assert_eq!(e.af0, -5.506284651346505e-5);
                assert!((e.af1 + 1.01287867e-11).abs() < 1e-19);
                assert_eq!(
                    nav.transmit_tow(1800 + u64::from(slip), 1023.),
                    Some(86436.001)
                );
                nav.push(1., 0., 3700, true);
                assert!(nav.selected.is_none() && nav.usable_ephemeris().is_none());
            }
        }
    }
    #[test]
    fn reject_invalid_and_inconsistent_navigation() {
        let mut damaged = PAGES.map(unpack);
        damaged[1][240] ^= 1;
        let nav = receive(1, damaged.to_vec(), true, false);
        assert_eq!((nav.valid, nav.rejected), (2, 1));
        assert!(!nav.cnav.unwrap().rejected.unwrap().cnav.unwrap().crc_valid);
        for (page, start, len, value) in [
            (0, 53, 1, 1),
            (1, 39, 11, 300),
            (2, 61, 11, 301),
            (2, 154, 13, 4096),
            (1, 38, 1, 1),
            (2, 21, 17, 14408),
            (2, 21, 17, 14405),
        ] {
            let mut pages = PAGES.map(unpack);
            set(&mut pages[page], start, len, value);
            let nav = receive(1, pages.to_vec(), false, true);
            assert!(
                nav.usable_ephemeris().is_none(),
                "page {page} field {start}"
            );
            if start == 21 {
                assert!(nav.anchor.is_none() && nav.rejected > 0)
            }
        }
        let mut pages = PAGES.map(unpack);
        for (page, next) in pages.iter_mut().zip([0, 2, 4]) {
            set(page, 21, 17, next);
        }
        let nav = receive(1, pages.to_vec(), true, false);
        assert_eq!(nav.week, Some(2061));
        assert_eq!(nav.transmit_tow(1800, 0.), Some(24.));
    }
    #[test]
    fn standalone_l2_position() {
        // Public broadcast MT10/11/30 in hex. Reference transmit times are
        // simulated, computed separately with Kepler iteration, satellite clocks,
        // Earth rotation and dry/wet delay for (45°, -93°, 250 m), TOW 603550.
        let mut observations = Vec::new();
        for line in include_str!("l2c-observations.txt").lines() {
            let mut fields = line.split_whitespace();
            let prn = fields.next().unwrap().parse().unwrap();
            let transmit_tow = fields.next().unwrap().parse().unwrap();
            let nav = receive(prn, fields.map(unpack).collect(), false, false);
            let eph = nav.usable_ephemeris().unwrap();
            assert!(eph.cnav.is_some() && !eph.cached);
            observations.push(pvt::Observation {
                prn,
                transmit_tow,
                week: nav.week,
                cn0: 42.,
                ephemeris: eph.clone(),
            });
        }
        let fix = pvt::solve(&observations, 0, None, Some(603550.00015)).unwrap();
        assert_eq!(fix.gps_week, 2450);
        assert!((fix.latitude - 45.).abs() < 1e-5 && (fix.longitude + 93.).abs() < 1e-5);
        assert!((fix.altitude_m - 250.).abs() < 1. && (fix.clock_bias_s - 0.00015).abs() < 3e-9);
        assert!(fix.residual_rms_m < 0.1);
        for row in fix.satellites {
            let expected = (603550.00015 - row.transmit_tow) * 299792458.;
            assert!((row.pseudorange_m - expected).abs() < 0.1);
        }
    }
    #[test]
    #[ignore = "performance measurement"]
    fn benchmark_cnav() {
        let mut c = Cnav::default();
        let start = std::time::Instant::now();
        for i in 0..200_000u64 {
            std::hint::black_box(c.push(1, if i % 7 < 3 { -1. } else { 1. }, i as f64 * 48000., i));
        }
        eprintln!(
            "CNAV FEC and frame search, 200000 symbols in {:?}",
            start.elapsed()
        );
    }
}
