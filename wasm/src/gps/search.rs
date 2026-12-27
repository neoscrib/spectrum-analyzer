//! The tracker owns the sample timeline, PRN rotation, independent verification
//! and channel admission. Only mixed, resampled dwells go to the FFT worker.
//! Replay and the single-worker fallback use the same scan and admission logic.
use super::{
    Complex, Config, GpsReceiver, Scan,
    acquisition::{Acquisition, Peak},
    tracking,
};
use wasm_bindgen::prelude::*;

pub(super) enum Engine {
    Ca(Acquisition),
    Cm(super::cm_search::CmSearch),
}
impl Engine {
    fn new(fs: f64, cfg: &Config) -> Self {
        if cfg.l2() {
            Self::Cm(super::cm_search::CmSearch::new(fs))
        } else {
            Self::Ca(Acquisition::new(fs))
        }
    }
}
impl Scan {
    fn new(prn: u8, end: u64, data: Vec<Complex>) -> Self {
        Self {
            prn,
            end,
            data,
            bin: 0,
            candidate: None,
            best: Peak {
                prn,
                ..Default::default()
            },
        }
    }

    /// Evaluate one cell on the frozen search dwell or one independent check.
    fn cell(&mut self, fft: &mut Engine, cfg: &Config, threshold: f64) -> bool {
        let checking = self.bin >= cfg.bins();
        let hz = if checking {
            self.best.doppler_hz
        } else {
            cfg.frequency_bias_hz - cfg.doppler_max_hz + self.bin as f64 * cfg.doppler_step_hz
        };
        let peak = match fft {
            Engine::Cm(engine) => {
                engine.evaluate(self.prn, &self.data, cfg, self.bin, hz, threshold)
            }
            Engine::Ca(engine) => engine.evaluate(
                self.prn,
                &self.data,
                hz,
                cfg.coherent_ms,
                cfg.noncoherent,
                threshold,
            ),
        };
        self.record(peak, cfg)
    }
    fn record(&mut self, mut peak: Peak, cfg: &Config) -> bool {
        let checking = self.bin >= cfg.bins();
        peak.sample = self.end;
        if checking || self.bin == 0 || peak.metric > self.best.metric {
            self.best = peak;
        }
        self.bin += 1;
        self.bin >= cfg.bins()
    }
}

impl GpsReceiver {
    fn begin_scan(&mut self) -> Option<Scan> {
        if self.channels.len() >= self.config.max_channels
            || self.ring.len() < self.window_samples()
            || self
                .config
                .prns
                .iter()
                .all(|p| self.channels.iter().any(|c| c.prn == *p))
        {
            return None;
        }
        for _ in 0..self.config.prns.len() {
            if self.next_prn == 0 {
                self.cycle += 1;
            }
            let prn = self.config.prns[self.next_prn];
            self.next_prn = (self.next_prn + 1) % self.config.prns.len();
            if !self.channels.iter().any(|c| c.prn == prn) {
                self.trace.search(self.samples, prn, "start");
                return Some(Scan::new(prn, self.samples, Vec::new()));
            }
        }
        None
    }

    fn finish_scan(&mut self, mut scan: Scan, checking: bool) {
        if !checking && scan.best.accepted {
            if self.config.l2() {
                scan.candidate = Some(scan.best.clone());
            }
            scan.data = Vec::new();
            self.scan = Some(scan);
            return;
        }
        let mut peak = scan.best;
        // Both CM estimates describe delay at the END of their own dwell.
        // Reject a different peak, even if it independently clears the CFAR test.
        if let Some(previous) = &scan.candidate {
            let dt = (peak.sample - previous.sample) as f64 / self.fs;
            let period = super::l2c::SLOTS as f64;
            let slots = dt * 1_023_000. * (1. + previous.doppler_hz / super::l2c::RF);
            let error = (peak.code_delay_chips - previous.code_delay_chips + slots + period / 2.)
                .rem_euclid(period)
                - period / 2.;
            peak.accepted &=
                error.abs() < 2. + dt * 5. && (peak.doppler_hz - previous.doppler_hz).abs() < 25.;
        }
        let event = if !checking {
            "rejected"
        } else if !peak.accepted {
            "verification-failed"
        } else {
            let lag = (self.samples - peak.sample) as usize;
            if lag > self.ring.len() || lag > 2 * 65536 {
                // Never start a stale NCO at the current sample. Ask for a
                // new independent verification if the worker fell behind.
                self.trace
                    .search(self.samples, scan.prn, "verification-expired");
                scan.best = peak;
                scan.end = scan.best.sample;
                scan.bin = self.config.bins();
                self.scan = Some(scan);
                return;
            }
            let mut channel = tracking::Channel::for_signal(
                &peak,
                self.fs,
                peak.sample,
                self.config.approximate_week,
                self.config.l2(),
            );
            channel.nav.ephemeris = self.ephemerides.get(&scan.prn).cloned();
            if lag > 0 {
                let (a, b) = self.ring.as_slices();
                let start = self.ring.len() - lag;
                let head = &a[start.min(a.len())..];
                let tail = &b[start.saturating_sub(a.len())..];
                channel.process(head, peak.sample, &mut self.trace);
                channel.process(tail, peak.sample + head.len() as u64, &mut self.trace);
            }
            self.channels.push(channel);
            "pull-in"
        };
        self.trace.search(self.samples, scan.prn, event);
        self.results.insert(scan.prn, peak);
        self.searched += 1;
    }

    pub(super) fn acquire(&mut self, budget: usize) {
        if self.remote {
            self.cancel_remote();
        }
        for _ in 0..budget.clamp(1, 16) {
            let Some(mut scan) = self.scan.take().or_else(|| self.begin_scan()) else {
                return;
            };
            let checking = scan.bin >= self.config.bins();
            if checking && self.samples < scan.end + self.window_samples() as u64 {
                self.scan = Some(scan);
                return;
            }
            if scan.data.is_empty() {
                scan.data = self.window().unwrap();
                scan.end = self.samples;
            }
            self.trace.cells += 1;
            let fft = self
                .acquisition
                .get_or_insert_with(|| Engine::new(self.fs, &self.config));
            if scan.cell(fft, &self.config, self.threshold) {
                self.finish_scan(scan, checking);
            } else {
                self.scan = Some(scan);
            }
        }
    }
}

#[wasm_bindgen]
impl GpsReceiver {
    /// Called only with no search request outstanding. Each dwell is sent
    /// once, even when it takes many block budgets to finish the scan.
    pub fn search_window(&mut self) -> Option<Vec<f32>> {
        self.remote = true;
        let mut scan = self.scan.take().or_else(|| self.begin_scan())?;
        if scan.bin != 0 && self.samples < scan.end + self.window_samples() as u64 {
            self.scan = Some(scan);
            return None;
        }
        scan.end = self.samples;
        self.scan = Some(scan);
        let data = self.window()?;
        Some(data.into_iter().flat_map(|c| [c.re, c.im]).collect())
    }

    pub fn search_prn(&self) -> u8 {
        self.scan.as_ref().map_or(0, |s| s.prn)
    }
    pub fn verify_hz(&self) -> Option<f64> {
        self.scan
            .as_ref()
            .filter(|s| s.best.accepted)
            .map(|s| s.best.doppler_hz)
    }
    pub fn cancel_remote(&mut self) {
        if let Some(scan) = self.scan.take() {
            self.trace.search(self.samples, scan.prn, "worker-fallback");
            self.next_prn = self
                .config
                .prns
                .iter()
                .position(|&p| p == scan.prn)
                .unwrap_or(0);
        }
        self.remote = false;
    }
    /// False ends the job, including a cancelled scan after a loss/reset.
    pub fn search_progress(
        &mut self,
        cells: usize,
        result: Option<String>,
    ) -> Result<bool, JsValue> {
        let Some(mut scan) = self.scan.take() else {
            return Ok(false);
        };
        self.trace.cells += cells;
        let checking = scan.best.accepted;
        scan.bin += cells;
        let Some(json) = result else {
            self.scan = Some(scan);
            return Ok(true);
        };
        let peak: Peak = serde_json::from_str(&json)
            .map_err(|_| JsValue::from_str("Invalid GPS search response"))?;
        if peak.sample != scan.end
            || peak.prn != scan.prn
            || scan.bin != self.config.bins() + usize::from(checking)
        {
            return Err(JsValue::from_str("Mismatched GPS search response"));
        }
        scan.best = peak;
        self.finish_scan(scan, checking);
        Ok(false)
    }
}

/// Owned by the separate worker. No tracking, navigation or live IQ queue.
#[wasm_bindgen]
pub struct GpsSearch {
    fft: Engine,
    samples_per_ms: usize,
    config: Config,
    threshold: f64,
    scan: Option<Scan>,
}
#[wasm_bindgen]
impl GpsSearch {
    #[wasm_bindgen(constructor)]
    pub fn new(config: &str, sample_rate: f64) -> Result<Self, JsValue> {
        let config = Config::parse(config)?;
        let threshold = config
            .threshold(sample_rate)
            .map_err(|e| JsValue::from_str(&e))?;
        Ok(Self {
            fft: Engine::new(sample_rate, &config),
            samples_per_ms: (sample_rate / 1000.).round() as usize,
            config,
            threshold,
            scan: None,
        })
    }
    pub fn begin(
        &mut self,
        prn: u8,
        end: f64,
        check_hz: Option<f64>,
        data: &[f32],
    ) -> Result<(), JsValue> {
        let n = self.samples_per_ms * self.config.window_ms();
        if !self.config.prns.contains(&prn)
            || !end.is_finite()
            || end < 0.
            || end.fract() != 0.
            || end > 9_007_199_254_740_991.
            || check_hz.is_some_and(|hz| !hz.is_finite())
            || data.len() != 2 * n
        {
            return Err(JsValue::from_str("Invalid GPS search window"));
        }
        let mut scan = Scan::new(
            prn,
            end as u64,
            data.as_chunks::<2>()
                .0
                .iter()
                .map(|&[i, q]| Complex::new(i, q))
                .collect(),
        );
        if let Some(hz) = check_hz {
            scan.bin = self.config.bins();
            scan.best.doppler_hz = hz;
        }
        self.scan = Some(scan);
        Ok(())
    }
    /// First row is the conjugated replica, then one row per fractional
    /// offset and dwell. A failed GPU attempt never consumes a search cell.
    pub fn spectra(&mut self) -> Result<Vec<f32>, JsValue> {
        let scan = self
            .scan
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Missing GPS dwell"))?;
        let cfg = &self.config;
        if scan.bin >= cfg.bins() {
            return Err(JsValue::from_str("Verification uses CPU"));
        }
        let sets = ((if cfg.l2() { 25. } else { 1000. }) / cfg.doppler_step_hz) as usize;
        Ok(match &mut self.fft {
            Engine::Ca(ca) => ca.spectra(scan.prn, &scan.data, cfg, sets),
            Engine::Cm(cm) => cm.spectra(scan.prn, &scan.data, cfg, sets),
        })
    }

    pub fn correlations(&mut self, values: &[f32]) -> Result<Option<String>, JsValue> {
        let scan = self
            .scan
            .as_mut()
            .ok_or_else(|| JsValue::from_str("Missing GPS dwell"))?;
        let cfg = &self.config;
        let stride = 2 * self.samples_per_ms * (if cfg.l2() { 20 } else { 1 }) * cfg.noncoherent;
        if values.is_empty()
            || values.len() % stride != 0
            || scan.bin + values.len() / stride > cfg.bins()
            || !values.iter().all(|v| v.is_finite())
        {
            return Err(JsValue::from_str("Invalid correlation batch"));
        }
        for cell in values.chunks_exact(stride) {
            let hz =
                cfg.frequency_bias_hz - cfg.doppler_max_hz + scan.bin as f64 * cfg.doppler_step_hz;
            let peak = match &mut self.fft {
                Engine::Ca(ca) => ca.correlated(scan.prn, hz, cfg, self.threshold, cell),
                Engine::Cm(cm) => cm.correlated(scan.prn, &scan.data, hz, self.threshold, cell),
            };
            scan.record(peak, cfg);
        }
        if scan.bin == cfg.bins() {
            let result = serde_json::to_string(&scan.best).unwrap();
            self.scan = None;
            return Ok(Some(result));
        }
        Ok(None)
    }
    pub fn step(&mut self) -> Result<Option<String>, JsValue> {
        let scan = self
            .scan
            .as_mut()
            .ok_or_else(|| JsValue::from_str("Missing GPS dwell"))?;
        if scan.cell(&mut self.fft, &self.config, self.threshold) {
            let result = serde_json::to_string(&scan.best).unwrap();
            self.scan = None;
            Ok(Some(result))
        } else {
            Ok(None)
        }
    }
}
