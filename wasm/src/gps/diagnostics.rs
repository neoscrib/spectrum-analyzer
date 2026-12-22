//! Evidence for the most recent ingest and its following search calls. Never
//! owns samples and never feeds back into a tracking or navigation decision.
use serde::Serialize;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    /// Exclusive end of the integration, in complex samples.
    pub sample: u64,
    pub prn: u8,
    pub state: &'static str,
    pub confirmed: bool,
    pub cn0: Option<f64>,
    pub doppler_hz: f64,
    pub carrier_phase_rad: f32,
    pub code_phase_chips: f64,
    pub code_rate_hz: f64,
    pub dll_chips: f64,
    pub pll_rad: f64,
    pub fll_hz: Option<f64>,
    pub early: f64,
    pub prompt_i: f64,
    pub prompt_q: f64,
    pub late: f64,
    pub carrier_lock: f64,
    pub filtered_dll_chips: f64,
    pub bad_score: u32,
    pub consecutive_bad: u32,
    pub good_score: u32,
    pub bit_sync: bool,
    pub edge_confidence: f64,
    pub failed_cn0: bool,
    pub failed_carrier: bool,
    pub failed_code: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loss {
    pub first_abnormal: Observation,
    pub declaration: Observation,
    pub reason: &'static str,
}
#[derive(Serialize)]
pub struct Search {
    pub sample: u64,
    pub prn: u8,
    pub event: &'static str,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    pub reset_expected_sample: Option<u64>,
    pub observations: Vec<Observation>,
    /// (exclusive end sample, PRN, mean squared prompt over ten epochs)
    pub prompt_power: Vec<(u64, u8, f64)>,
    pub losses: Vec<Loss>,
    pub searches: Vec<Search>,
    pub cells: usize,
    pub ring_samples: usize,
    pub ring_limit: usize,
    pub omitted: usize,
}
impl Diagnostics {
    pub fn new() -> Self {
        Self {
            reset_expected_sample: None,
            observations: Vec::with_capacity(48),
            prompt_power: Vec::with_capacity(64),
            losses: Vec::with_capacity(16),
            searches: Vec::with_capacity(32),
            cells: 0,
            ring_samples: 0,
            ring_limit: 0,
            omitted: 0,
        }
    }
    pub fn begin(&mut self) {
        self.reset_expected_sample = None;
        self.observations.clear();
        self.prompt_power.clear();
        self.losses.clear();
        self.searches.clear();
        self.cells = 0;
        self.omitted = 0;
    }
    pub fn search(&mut self, sample: u64, prn: u8, event: &'static str) {
        if self.searches.len() < 64 {
            self.searches.push(Search { sample, prn, event });
        } else {
            self.omitted += 1;
        }
    }
}
