//! Receive-only GPS L1 C/A and L2C receiver. Signal processing follows IS-GPS-200N;
//! no browser geolocation, orbit service or externally supplied fix is used.
mod acquisition;
mod ca;
mod cache;
mod cm_search;
mod cnav;
mod diagnostics;
mod l2c;
mod nav;
mod pvt;
#[cfg(test)]
mod recorded;
mod search;
mod synthetic;
mod tracking;
use rustfft::num_complex::Complex32 as Complex;
pub use search::GpsSearch;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
pub use synthetic::GpsTestSource;
use wasm_bindgen::prelude::*;

#[derive(Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Signal {
    #[default]
    L1,
    L2c,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub signal: Signal,
    pub prns: Vec<u8>,
    pub doppler_max_hz: f64,
    pub doppler_step_hz: f64,
    pub frequency_bias_hz: f64,
    pub coherent_ms: usize,
    pub noncoherent: usize,
    pub max_channels: usize,
    pub work_budget: usize,
    pub pfa: f64,
    pub approximate_week: Option<i32>,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            signal: Signal::L1,
            prns: (1..=32).collect(),
            doppler_max_hz: 10000.,
            doppler_step_hz: 500.,
            frequency_bias_hz: 0.,
            coherent_ms: 1,
            noncoherent: 16,
            max_channels: 16,
            work_budget: 4,
            pfa: 0.001,
            approximate_week: None,
        }
    }
}
impl Config {
    fn parse(config: &str) -> Result<Self, JsValue> {
        serde_json::from_str(config)
            .map_err(|e| JsValue::from_str(&format!("Invalid GPS settings: {e}")))
    }
    fn l2(&self) -> bool {
        self.signal == Signal::L2c
    }
    fn window_ms(&self) -> usize {
        self.coherent_ms * (self.noncoherent + usize::from(self.l2()))
    }
    fn bins(&self) -> usize {
        (2. * self.doppler_max_hz / self.doppler_step_hz).floor() as usize + 1
    }
    fn threshold(&self, fs: f64) -> Result<f64, String> {
        self.validate()?;
        if !(2_046_000. ..=8_000_000.).contains(&fs) {
            return Err("GPS requires 2.046–8 MSPS complex IQ.".into());
        }
        Ok(acquisition::threshold(
            self.noncoherent,
            self.bins() as u64
                * (fs / 1000.).round() as u64
                * self.prns.len() as u64
                * if self.l2() { 20 } else { 1 },
            self.pfa,
        ))
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.prns.is_empty()
            || self.prns.len() > if self.l2() { 115 } else { 32 }
            || self.prns.iter().any(|p| {
                if self.l2() {
                    l2c::index(*p).is_none()
                } else {
                    !(1..=32).contains(p)
                }
            })
            || self
                .prns
                .iter()
                .enumerate()
                .any(|(i, p)| self.prns[..i].contains(p))
        {
            return Err("Choose distinct PRNs supported by the selected GPS signal.".into());
        }
        if !self.doppler_max_hz.is_finite()
            || !(500. ..=100000.).contains(&self.doppler_max_hz)
            || !(if self.l2() {
                &[12.5, 25.][..]
            } else {
                &[125., 250., 500., 1000.][..]
            })
            .contains(&self.doppler_step_hz)
            || self.doppler_step_hz > 500. / self.coherent_ms.max(1) as f64
        {
            return Err(
                "Choose a valid Doppler range and step (at most 500 Hz / coherent millisecond)."
                    .into(),
            );
        }
        if !self.frequency_bias_hz.is_finite()
            || self.frequency_bias_hz.abs() > 200000.
            || if self.l2() {
                self.coherent_ms != 20 || ![1, 2, 4].contains(&self.noncoherent)
            } else {
                ![1, 2].contains(&self.coherent_ms)
                    || ![4, 8, 16, 32, 64].contains(&self.noncoherent)
            }
            || !(4..=16).contains(&self.max_channels)
            || !(1..=16).contains(&self.work_budget)
            || !self.pfa.is_finite()
            || !(1e-6..=0.01).contains(&self.pfa)
        {
            return Err("Invalid GPS acquisition settings.".into());
        }
        Ok(())
    }
}
struct Scan {
    prn: u8,
    data: Vec<Complex>,
    end: u64,
    bin: usize,
    best: acquisition::Peak,
    candidate: Option<acquisition::Peak>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AcquisitionStatus<'a> {
    cycle: u32,
    #[serde(skip_serializing_if = "<[u8]>::is_empty")]
    priority_prns: &'a [u8],
    prn: Option<u8>,
    bin: usize,
    bins: usize,
    searched: u32,
    threshold: f64,
    results: Vec<&'a acquisition::Peak>,
    verifying: bool,
    capacity_reached: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot<'a> {
    signal: Signal,
    sample: u64,
    sample_rate: f64,
    gaps: u32,
    losses: u32,
    acquisition: AcquisitionStatus<'a>,
    channels: Vec<tracking::ChannelStatus>,
    subframes: &'a VecDeque<nav::NavFrame>,
    ephemerides: Vec<&'a nav::Ephemeris>,
    #[serde(skip_serializing_if = "cache::Updates::is_empty")]
    cache_updates: cache::Updates,
    iono_utc: &'a Option<nav::IonoUtc>,
    fix: &'a Option<pvt::Fix>,
    reason: &'a str,
    clock_epoch: Option<(u64, f64)>,
}
#[wasm_bindgen]
pub struct GpsReceiver {
    config: Config,
    fs: f64,
    format: u8,
    samples: u64,
    started: bool,
    mixer: Complex,
    mixer_step: Complex,
    mixing: bool,
    input: Vec<Complex>,
    ring: VecDeque<Complex>,
    acquisition: Option<search::Engine>,
    remote: bool,
    scan: Option<Scan>,
    next_prn: usize,
    startup_priority_count: usize,
    results: HashMap<u8, acquisition::Peak>,
    channels: Vec<tracking::Channel>,
    ephemerides: HashMap<u8, nav::Ephemeris>,
    cache_updates: Option<cache::Updates>,
    iono: Option<nav::IonoUtc>,
    history: VecDeque<nav::NavFrame>,
    gaps: u32,
    losses: u32,
    cycle: u32,
    searched: u32,
    threshold: f64,
    clock_epoch: Option<(u64, f64)>,
    fix: Option<pvt::Fix>,
    reason: String,
    trace: diagnostics::Diagnostics,
}
impl GpsReceiver {
    fn build(config: Config, fs: f64, offset: f64, format: u8) -> Result<Self, String> {
        let threshold = config.threshold(fs)?;
        if !offset.is_finite() || offset.abs() + 1_023_000. > fs / 2. || format > 2 {
            return Err(
                "GPS requires 2.046–8 MSPS complex IQ with the signal main lobe inside the capture."
                    .into(),
            );
        }
        Ok(Self {
            trace: diagnostics::Diagnostics::new(),
            acquisition: None,
            remote: false,
            config,
            fs,
            format,
            samples: 0,
            started: false,
            mixer: Complex::new(1., 0.),
            mixer_step: Complex::from_polar(1., (-std::f64::consts::TAU * offset / fs) as f32),
            mixing: offset != 0.,
            input: Vec::with_capacity(65536),
            ring: VecDeque::new(),
            scan: None,
            next_prn: 0,
            startup_priority_count: 0,
            results: HashMap::new(),
            channels: vec![],
            ephemerides: HashMap::new(),
            cache_updates: None,
            iono: None,
            history: VecDeque::new(),
            gaps: 0,
            losses: 0,
            cycle: 0,
            searched: 0,
            threshold,
            clock_epoch: None,
            fix: None,
            reason: "Waiting for acquisition, validated navigation timing and broadcast ephemeris."
                .into(),
        })
    }
    fn window_samples(&self) -> usize {
        (self.fs * 0.001 * self.config.window_ms() as f64).ceil() as usize + 2
    }
    fn window(&self) -> Option<Vec<Complex>> {
        let size = self.window_samples();
        if self.ring.len() < size {
            return None;
        }
        let n = (self.fs / 1000.).round() as usize * self.config.window_ms();
        let duration = self.config.window_ms() as f64 * 0.001;
        let begin = self.ring.len() as f64 - self.fs * duration;
        let step = self.fs / ((self.fs / 1000.).round() * 1000.);
        if step == 1. {
            return Some(
                self.ring
                    .iter()
                    .skip(self.ring.len() - n)
                    .copied()
                    .collect(),
            );
        }
        Some(
            (0..n)
                .map(|i| {
                    let at = begin + i as f64 * step;
                    let index = at.floor() as usize;
                    let fraction = (at - index as f64) as f32;
                    self.ring[index] * (1. - fraction)
                        + self
                            .ring
                            .get(index + 1)
                            .copied()
                            .unwrap_or(self.ring[index])
                            * fraction
                })
                .collect(),
        )
    }
    fn update_position(&mut self) {
        let observations: Vec<_> = self
            .channels
            .iter()
            .filter_map(|channel| {
                if channel.good_ms < 500 || channel.last_sample != self.samples {
                    return None;
                }
                let eph = channel.nav.usable_ephemeris()?;
                let tow = channel.nav.transmit_tow(channel.epoch, channel.phase)?;
                if eph.health != 0 || pvt::wrapped(tow - eph.toe).abs() > 7200. {
                    return None;
                }
                Some(pvt::Observation {
                    prn: channel.prn,
                    transmit_tow: tow,
                    week: channel.nav.transmit_week(channel.epoch, channel.phase),
                    cn0: channel.cn0?,
                    ephemeris: eph.clone(),
                })
            })
            .collect();
        if self.clock_epoch.is_none() && observations.len() >= 4 {
            let first = observations[0].transmit_tow;
            let latest = observations
                .iter()
                .map(|o| first + pvt::wrapped(o.transmit_tow - first))
                .fold(f64::NEG_INFINITY, f64::max);
            self.clock_epoch = Some((self.samples, latest + 0.075));
        }
        let reference = self
            .clock_epoch
            .map(|(sample, tow)| tow + (self.samples - sample) as f64 / self.fs);
        match pvt::solve(&observations, self.samples, self.iono.as_ref(), reference) {
            Ok(fix) => {
                self.fix = Some(fix);
                self.reason.clear();
            }
            Err(reason) => {
                self.fix = None;
                self.reason = reason;
            }
        }
    }
    fn ingest(&mut self, bytes: &[u8], first: u64) -> Result<u32, String> {
        let stride = [2, 4, 8][self.format as usize];
        if !bytes.len().is_multiple_of(stride) || bytes.len() > 65536 * stride {
            return Err(
                "GPS IQ block must contain at most 65,536 complete complex samples.".into(),
            );
        }
        self.trace.begin();
        if self.started && first != self.samples {
            self.trace.reset_expected_sample = Some(self.samples);
            self.gaps += 1;
            self.channels.clear();
            self.ring.clear();
            self.scan = None;
            self.results.clear();
            self.ephemerides.clear();
            self.history.clear();
            self.iono = None;
            self.clock_epoch = None;
            self.fix = None;
            self.mixer = Complex::new(1., 0.);
        }
        self.samples = first;
        self.started = true;
        self.input.clear();
        for (i, pair) in bytes.chunks_exact(stride).enumerate() {
            let value = match self.format {
                0 => Complex::new(
                    (pair[0] as f32 - 127.5) / 128.,
                    (pair[1] as f32 - 127.5) / 128.,
                ),
                1 => Complex::new(
                    i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32768.,
                    i16::from_le_bytes([pair[2], pair[3]]) as f32 / 32768.,
                ),
                _ => Complex::new(
                    f32::from_le_bytes(pair[..4].try_into().unwrap()),
                    f32::from_le_bytes(pair[4..].try_into().unwrap()),
                ),
            };
            if !value.re.is_finite() || !value.im.is_finite() || value.norm_sqr() > 1e12 {
                return Err("GPS IQ contains non-finite or unsupported float amplitudes.".into());
            }
            if self.mixing {
                self.input.push(value * self.mixer);
                self.mixer *= self.mixer_step;
                if (first + i as u64) & 1023 == 1023 {
                    self.mixer /= self.mixer.norm().max(1e-12);
                }
            } else {
                self.input.push(value);
            }
        }
        for channel in &mut self.channels {
            let before = channel.nav.valid;
            channel.process(&self.input, first, &mut self.trace);
            if channel.nav.valid > before {
                for frame in channel
                    .nav
                    .frames
                    .iter()
                    .rev()
                    .take((channel.nav.valid - before) as usize)
                    .rev()
                {
                    self.history.push_back(frame.clone());
                }
                let prn = channel.prn;
                if let Some(eph) = channel.nav.usable_ephemeris() {
                    let previous = self.ephemerides.insert(prn, eph.clone());
                    if let Some(updates) = &mut self.cache_updates
                        && cache::changed(&channel.nav, eph, previous.as_ref())
                    {
                        updates.insert(prn, cache::encode(&channel.nav));
                    }
                } else if self.ephemerides.remove(&prn).is_some()
                    && let Some(updates) = &mut self.cache_updates
                {
                    // Fresh conflicting health/issue data also invalidates
                    // the seed for any later reacquisition.
                    updates.insert(prn, None);
                }
            }
            if self.config.l2() && (channel.lost || channel.nav.ephemeris.is_none()) {
                self.ephemerides.remove(&channel.prn);
            }
            if let Some(iono) = &channel.nav.iono {
                if self.config.l2() {
                    let old = self.iono.get_or_insert_with(nav::IonoUtc::default);
                    if iono.iono_valid {
                        old.alpha = iono.alpha;
                        old.beta = iono.beta;
                        old.iono_valid = true;
                    }
                    if iono.utc_valid {
                        *old = nav::IonoUtc {
                            alpha: old.alpha,
                            beta: old.beta,
                            iono_valid: old.iono_valid,
                            ..iono.clone()
                        };
                    }
                } else {
                    self.iono = Some(iono.clone());
                }
            }
            if channel.lost {
                self.losses += 1;
                self.next_prn = self
                    .config
                    .prns
                    .iter()
                    .position(|p| *p == channel.prn)
                    .unwrap_or(0);
                if let Some(scan) = self.scan.take() {
                    self.trace.search(
                        first + self.input.len() as u64,
                        scan.prn,
                        "cancelled-for-reacquisition",
                    );
                }
            }
        }
        self.channels.retain(|c| !c.lost);
        while self.history.len() > 64 {
            self.history.pop_front();
        }
        // A live verification may return after the next input block. Keep
        // two blocks of mixed IQ to catch up just the newly verified PRN.
        let keep = self
            .window_samples()
            .max(if self.remote { 2 * 65536 } else { 0 });
        if self.input.len() >= keep {
            self.ring.clear();
            self.ring
                .extend(self.input[self.input.len() - keep..].iter().copied());
        } else {
            let excess = (self.ring.len() + self.input.len()).saturating_sub(keep);
            self.ring.drain(..excess);
            self.ring.extend(self.input.iter().copied());
        }
        self.trace.ring_samples = self.ring.len();
        self.trace.ring_limit = keep;
        self.samples = first + self.input.len() as u64;
        Ok(self.input.len() as u32)
    }
}
#[wasm_bindgen]
impl GpsReceiver {
    #[wasm_bindgen(constructor)]
    pub fn new(
        config: &str,
        sample_rate: f64,
        offset: f64,
        format: u8,
    ) -> Result<GpsReceiver, JsValue> {
        let config = Config::parse(config)?;
        Self::build(config, sample_rate, offset, format).map_err(|e| JsValue::from_str(&e))
    }
    pub fn process(&mut self, iq: &[u8], first_sample: f64) -> Result<u32, JsValue> {
        if !first_sample.is_finite()
            || first_sample < 0.
            || first_sample.fract() != 0.
            || first_sample > 9_007_199_254_740_991.
        {
            return Err(JsValue::from_str("Invalid GPS sample timestamp."));
        }
        self.ingest(iq, first_sample as u64)
            .map_err(|e| JsValue::from_str(&e))
    }
    pub fn search(&mut self, budget: usize) {
        self.acquire(budget);
    }
    pub fn diagnostics(&self) -> String {
        serde_json::to_string(&self.trace).unwrap()
    }
    pub fn status(&mut self) -> String {
        self.update_position();
        let mut results: Vec<_> = self.results.values().collect();
        results.sort_by_key(|p| p.prn);
        let mut ephemerides: Vec<_> = self.ephemerides.values().collect();
        ephemerides.sort_by_key(|e| e.prn);
        serde_json::to_string(&Snapshot {
            signal: self.config.signal,
            sample: self.samples,
            sample_rate: self.fs,
            gaps: self.gaps,
            losses: self.losses,
            acquisition: AcquisitionStatus {
                cycle: self.cycle,
                priority_prns: &self.config.prns[..self.startup_priority_count],
                prn: self.scan.as_ref().map(|s| s.prn),
                bin: self.scan.as_ref().map_or(0, |s| s.bin),
                bins: self.config.bins(),
                searched: self.searched,
                threshold: self.threshold,
                results,
                verifying: self
                    .scan
                    .as_ref()
                    .is_some_and(|s| s.bin >= self.config.bins()),
                capacity_reached: self.channels.len() >= self.config.max_channels,
            },
            channels: self.channels.iter().map(|c| c.status()).collect(),
            subframes: &self.history,
            ephemerides,
            cache_updates: self
                .cache_updates
                .as_mut()
                .map(std::mem::take)
                .unwrap_or_default(),
            iono_utc: &self.iono,
            fix: &self.fix,
            reason: &self.reason,
            clock_epoch: self.clock_epoch,
        })
        .unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rustfft::num_complex::Complex32 as C;
    #[test]
    fn sixteen_channels_follow_the_same_stream() {
        // A composite of 16 distinct L2 codes, initialized at known CM phase.
        // The receiver must discover CL offsets across the 1.5 s wrap.
        let config = Config {
            signal: Signal::L2c,
            coherent_ms: 20,
            noncoherent: 1,
            doppler_step_hz: 25.,
            ..Default::default()
        };
        let mut rx = GpsReceiver::build(config, 2_400_000., 0., 0).unwrap();
        let mut mix = vec![0i16; 2 * l2c::CL];
        for prn in 1..=16 {
            let peak = acquisition::Peak {
                prn,
                ..Default::default()
            };
            rx.channels
                .push(tracking::Channel::for_signal(&peak, rx.fs, 0, None, true));
            let cm = l2c::code(prn, false);
            let cl = l2c::code(prn, true);
            for (i, &v) in cl.iter().enumerate() {
                mix[2 * i] += cm[i % cm.len()] as i16;
                mix[2 * i + 1] += v as i16;
            }
        }
        assert!(rx.search_window().is_none());
        let mut block = vec![128u8; 2 * 49321];
        for _ in 0..85 {
            for (i, pair) in block.as_chunks_mut::<2>().0.iter_mut().enumerate() {
                let k = (rx.samples as usize + i) * 341 / 800;
                pair[0] = (128 + mix[k % mix.len()] * 6) as u8;
            }
            rx.ingest(&block, rx.samples).unwrap();
        }
        assert_eq!(rx.losses, 0);
        assert_eq!(rx.channels.len(), 16);
        for c in &rx.channels {
            assert_eq!(c.status().state, "tracking");
            assert_eq!(
                c.status().cl_epoch,
                Some((rx.samples / 48000 % 75) as usize)
            );
        }
        assert!(rx.search_window().is_none());
    }
    #[test]
    fn published_recording_acquisition_and_lnav() {
        let Ok(path) = std::env::var("GPS_CAPTURE") else {
            return;
        };
        let bytes = std::fs::read(path).unwrap();
        let iq: Vec<C> = bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|b| {
                C::new(
                    i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.,
                    i16::from_le_bytes([b[2], b[3]]) as f32 / 32768.,
                )
            })
            .collect();
        let fs = 4_000_000.;
        let size = 64000;
        let mut acquisition = acquisition::Acquisition::new(fs);
        let limit = acquisition::threshold(16, 4000 * 41 * 32, 0.001);
        let mut best = acquisition::Peak::default();
        for bin in -20..=20 {
            let peak = acquisition.evaluate(12, &iq[..size], bin as f64 * 500., 1, 16, limit);
            if peak.metric > best.metric {
                best = peak;
            }
        }
        eprintln!(
            "Acquisition {} delay {:.3} Hz {:.3}, metric {:.3}/{:.3}, second {:.3}",
            best.prn,
            best.code_delay_chips,
            best.doppler_hz,
            best.metric,
            limit,
            best.secondary_ratio
        );
        assert!(best.accepted);
        assert!((1023. - best.code_delay_chips - 151.6).abs() < 2.);
        assert!((best.doppler_hz + 200.).abs() < 100.);
        let mut channel = tracking::Channel::new(&best, fs, size as u64, Some(2203));
        for (chunk, block) in iq[size..].chunks(65536).enumerate() {
            channel.process(
                block,
                (size + chunk * 65536) as u64,
                &mut diagnostics::Diagnostics::new(),
            );
            if chunk % 61 == 0 {
                eprintln!(
                    "Tracking {}",
                    serde_json::to_string(&channel.status()).unwrap()
                );
            }
        }
        eprintln!(
            "Final tracking {}",
            serde_json::to_string(&channel.status()).unwrap()
        );
        assert!(!channel.lost);
        assert!(channel.nav.valid >= 1);
        assert_eq!(channel.nav.week, Some(2203));
    }
    fn stream(path: &str, fs: f64, format: u8, week: i32) -> GpsReceiver {
        use std::io::Read;
        let mut file = std::fs::File::open(path).unwrap();
        let config = Config {
            approximate_week: Some(week),
            max_channels: 12,
            work_budget: 16,
            ..Default::default()
        };
        let mut receiver = GpsReceiver::build(config, fs, 0., format).unwrap();
        let mut bytes = vec![0u8; 65536 * [2, 4, 8][format as usize]];
        loop {
            let mut size = 0;
            while size < bytes.len() {
                let got = file.read(&mut bytes[size..]).unwrap();
                if got == 0 {
                    break;
                }
                size += got;
            }
            if size == 0 {
                break;
            }
            receiver.ingest(&bytes[..size], receiver.samples).unwrap();
            receiver.acquire(16);
            if receiver.samples % (fs as u64 / 2) < 65536 {
                receiver.update_position();
            }
        }
        receiver.update_position();
        receiver
    }
    #[test]
    fn published_recording_all_satellites() {
        let Ok(path) = std::env::var("GPS_CAPTURE") else {
            return;
        };
        let receiver = stream(&path, 4_000_000., 1, 2203);
        for channel in &receiver.channels {
            eprintln!(
                "Published PRN {} C/N0 {:?}, subframes {}",
                channel.prn, channel.cn0, channel.nav.valid
            );
        }
        for prn in [2, 11, 12, 22, 25, 31, 32] {
            assert!(
                receiver.channels.iter().any(|c| c.prn == prn),
                "Missing published PRN {prn}"
            );
        }
        assert!(receiver.history.len() >= 7);
        assert!(
            receiver.fix.is_none(),
            "15 s does not contain a complete cold-start ephemeris set"
        );
    }
    #[test]
    fn independent_simulator_position() {
        let Ok(path) = std::env::var("GPS_SIM_CAPTURE") else {
            return;
        };
        let receiver = stream(&path, 2_400_000., 1, 2190);
        eprintln!(
            "Synthetic status {}",
            serde_json::to_string(
                &receiver
                    .channels
                    .iter()
                    .map(|c| c.status())
                    .collect::<Vec<_>>()
            )
            .unwrap()
        );
        let fix = receiver
            .fix
            .as_ref()
            .unwrap_or_else(|| panic!("No generated RF fix: {}", receiver.reason));
        eprintln!(
            "Independent generated RF fix {}",
            serde_json::to_string(fix).unwrap()
        );
        assert!((fix.latitude - 45.).abs() < 0.001);
        assert!((fix.longitude + 93.).abs() < 0.001);
        assert!((fix.altitude_m - 300.).abs() < 200.);
        assert!(
            pvt::wrapped(fix.gps_tow - (518400. + receiver.samples as f64 / 2_400_000.)).abs()
                < 0.0001
        );
        assert!(fix.satellites.len() >= 4);
        let observations: Vec<_> = receiver
            .channels
            .iter()
            .filter_map(|c| {
                Some(pvt::Observation {
                    prn: c.prn,
                    transmit_tow: c.nav.transmit_tow(c.epoch, c.phase)?,
                    week: c.nav.transmit_week(c.epoch, c.phase),
                    cn0: c.cn0?,
                    ephemeris: c.nav.usable_ephemeris()?.clone(),
                })
            })
            .collect();
        let solve = |obs: &[pvt::Observation]| {
            pvt::solve(
                obs,
                receiver.samples,
                receiver.iono.as_ref(),
                Some(fix.clock_reference_tow),
            )
        };
        assert!(
            solve(&observations[..3]).is_err(),
            "Three satellites must not produce a standalone fix"
        );
        let mut bad = observations.clone();
        bad[0].transmit_tow += 0.2;
        assert!(
            solve(&bad).is_err(),
            "Inconsistent HOW timing must not produce a fix"
        );
        bad = observations.clone();
        bad[0].ephemeris.health = 1;
        assert!(
            solve(&bad).is_err(),
            "Unhealthy observations must not enter the solution"
        );
        bad = observations.clone();
        bad[0].ephemeris.toe -= 14400.;
        assert!(
            solve(&bad).is_err(),
            "Stale ephemeris must not produce a fix"
        );
        bad = observations.clone();
        bad[0].transmit_tow += 2000. / pvt::C;
        let robust = solve(&bad).expect("Reject one inconsistent 2 km pseudorange");
        assert!((robust.latitude - fix.latitude).abs() < 0.0005);
        assert!((robust.longitude - fix.longitude).abs() < 0.0005);
        assert!(robust.satellites.len() < fix.satellites.len());
    }
}
