use super::{
    acquisition::Peak,
    ca,
    diagnostics::{Diagnostics, Loss, Observation},
    l2c,
    nav::Navigation,
};
use rustfft::num_complex::{Complex32 as C, Complex64 as Z};
use serde::Serialize;
use std::f64::consts::TAU;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelStatus {
    pub sample: u64,
    pub code_epoch: u64,
    pub prn: u8,
    pub state: &'static str,
    pub cn0: Option<f64>,
    pub doppler_hz: f64,
    pub code_phase_chips: f64,
    pub code_error_chips: f64,
    pub code_rate_hz: f64,
    pub carrier_lock: f64,
    pub lock_seconds: f64,
    pub bit_sync: bool,
    pub bit_edge_confidence: f64,
    pub valid_subframes: u32,
    pub rejected_candidates: u32,
    pub tow: Option<f64>,
    pub gps_week: Option<i32>,
    pub week_era_resolved: bool,
    pub ephemeris: bool,
    pub health: Option<u8>,
    pub early: f64,
    pub prompt: f64,
    pub late: f64,
    pub raw_bits: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cl_epoch: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cl_contrast: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_rejected_cnav: Option<super::nav::NavFrame>,
}
pub struct Channel {
    pub prn: u8,
    pub nav: Navigation,
    pub epoch: u64,
    pub phase: f64,
    pub lost: bool,
    pub good_ms: u32,
    pub last_sample: u64,
    pub cn0: Option<f64>,
    chips: Vec<f32>,
    pilot: Option<l2c::Pilot>,
    fs: f64,
    carrier: C,
    carrier_step: C,
    frequency: f64,
    doppler: f64,
    code_step: f64,
    code_integral: f64,
    code_error: f64,
    code_lock_error: f64,
    epoch_start: f64,
    e: C,
    p: C,
    l: C,
    previous: Option<Z>,
    count: usize,
    elapsed: u32,
    bad: u32,
    confirmed: bool,
    first_abnormal: Option<Observation>,
    consecutive_bad: u32,
    prompt_sum: f64,
    m2: f64,
    m4: f64,
    lock_re: f64,
    lock_power: f64,
    carrier_lock: f64,
    early: f64,
    prompt: f64,
    late: f64,
    partial: bool,
    reference: Option<i32>,
}
fn costas(angle: f64) -> f64 {
    (2. * angle).sin().atan2((2. * angle).cos()) * 0.5
}
impl Channel {
    #[cfg(test)]
    pub fn new(peak: &Peak, fs: f64, at: u64, reference: Option<i32>) -> Self {
        Self::for_signal(peak, fs, at, reference, false)
    }
    pub fn for_signal(peak: &Peak, fs: f64, at: u64, reference: Option<i32>, l2: bool) -> Self {
        let phase = (-peak.code_delay_chips).rem_euclid(if l2 { l2c::SLOTS as f64 } else { 1023. });
        let code_rate =
            1_023_000. * (1. + peak.doppler_hz / if l2 { l2c::RF } else { 1_575_420_000. });
        Self {
            prn: peak.prn,
            nav: {
                let mut nav = Navigation::new(peak.prn, reference);
                if l2 {
                    nav.cnav = Some(Box::default());
                }
                nav
            },
            epoch: 0,
            phase,
            lost: false,
            good_ms: 0,
            last_sample: at,
            cn0: None,
            chips: if l2 {
                l2c::replica(peak.prn)
            } else {
                ca::code(peak.prn).to_vec()
            },
            pilot: l2.then(|| l2c::Pilot::new(peak.prn)),
            fs,
            carrier: C::from_polar(1., -peak.carrier_phase as f32),
            carrier_step: C::from_polar(1., (-TAU * peak.doppler_hz / fs) as f32),
            frequency: peak.doppler_hz,
            doppler: peak.doppler_hz,
            code_step: code_rate / fs,
            code_integral: 0.,
            code_error: 0.,
            code_lock_error: 0.,
            epoch_start: at as f64 - phase / code_rate * fs,
            e: C::default(),
            p: C::default(),
            l: C::default(),
            previous: None,
            count: 0,
            elapsed: 0,
            bad: 0,
            confirmed: false,
            first_abnormal: None,
            consecutive_bad: 0,
            prompt_sum: 0.,
            m2: 0.,
            m4: 0.,
            lock_re: 0.,
            lock_power: 0.,
            carrier_lock: 0.,
            early: 0.,
            prompt: 0.,
            late: 0.,
            partial: true,
            reference,
        }
    }
    pub fn process(&mut self, iq: &[C], first: u64, trace: &mut Diagnostics) {
        if self.pilot.is_some() {
            self.correlate::<20460>(iq, first, trace)
        } else {
            self.correlate::<1023>(iq, first, trace)
        }
    }
    // Specialize at compile time to keep the L1 per-sample path branch free.
    fn correlate<const PERIOD: usize>(&mut self, iq: &[C], first: u64, trace: &mut Diagnostics) {
        let period = PERIOD as f64;
        for (i, input) in iq.iter().enumerate() {
            let mixed = *input * self.carrier;
            let v = mixed;
            let early = self.phase + 0.5;
            let early = if early >= period {
                early - period
            } else {
                early
            } as usize;
            let late = self.phase - 0.5;
            let late = if late < 0. { late + period } else { late } as usize;
            self.e += v * self.chips[early];
            let slot = self.phase as usize;
            self.p += v * self.chips[slot];
            if PERIOD == l2c::SLOTS && slot & 1 == 1 {
                self.pilot.as_mut().unwrap().sample(slot / 2, v);
            }
            self.l += v * self.chips[late];
            self.count += 1;
            self.carrier *= self.carrier_step;
            if (first + i as u64) & 1023 == 1023 {
                self.carrier /= self.carrier.norm().max(1e-12);
            }
            self.phase += self.code_step;
            if self.phase >= period {
                self.phase -= period;
                let boundary = (first + i as u64 + 1) as f64 - self.phase / self.code_step;
                self.finish_epoch(boundary, first + i as u64 + 1, trace);
                self.epoch += 1;
                self.epoch_start = boundary;
            }
        }
        self.last_sample = first + iq.len() as u64;
    }
    fn finish_epoch(&mut self, end: f64, sample: u64, trace: &mut Diagnostics) {
        if self.partial {
            self.partial = false;
            if let Some(p) = self.pilot.as_mut() {
                p.clear()
            }
            self.e = C::default();
            self.p = C::default();
            self.l = C::default();
            self.count = 0;
            return;
        }
        let l2 = self.pilot.is_some();
        let ms = if l2 { 20 } else { 1 };
        let cl = self
            .pilot
            .as_mut()
            .and_then(|pilot| pilot.finish(self.epoch, self.p));
        self.elapsed = self.elapsed.saturating_add(ms);
        let dt = ((end - self.epoch_start) / self.fs).clamp(0.0005 * ms as f64, 0.002 * ms as f64);
        let norm = (self.count as f64).max(1.);
        // Correlate F32 IQ in F32; promote once per code epoch for loop filters
        // and navigation. Code/sample time stays F64 for pseudorange accuracy.
        let p = Z::new(self.p.re as f64, self.p.im as f64) / norm;
        self.early = (self.e.re as f64).hypot(self.e.im as f64) / norm;
        self.prompt = p.norm();
        self.late = (self.l.re as f64).hypot(self.l.im as f64) / norm;
        let power = p.norm_sqr();
        self.prompt_sum += power;
        if l2 || self.epoch.is_multiple_of(10) {
            trace.prompt_power.push((
                sample,
                self.prn,
                self.prompt_sum / if l2 { 1. } else { 10. },
            ));
            self.prompt_sum = 0.;
        }
        let alpha = ms as f64 / self.elapsed.min(if l2 { 400 } else { 200 }) as f64;
        self.m2 += (power - self.m2) * alpha;
        self.m4 += (power * power - self.m4) * alpha;
        self.lock_re += ((p * p).re - self.lock_re) * alpha;
        self.lock_power += (power - self.lock_power) * alpha;
        self.carrier_lock = (self.lock_re / self.lock_power.max(1e-20)).clamp(-1., 1.);
        if self.elapsed >= 100 {
            let signal = (2. * self.m2 * self.m2 - self.m4).max(0.).sqrt();
            let noise = (self.m2 - signal).max(self.m2 * 1e-6).max(1e-20);
            self.cn0 = Some((10. * (signal / noise / dt).max(1e-6).log10()).clamp(0., 65.));
            self.carrier_lock = (self.lock_re / signal.max(1e-20)).clamp(-1., 1.);
        }
        let phase = if let Some(q) = cl {
            // CM data signs disappear on squaring. The data-free CL prompt
            // provides an independent carrier discriminator after validation.
            let q = Z::new(q.re as f64, q.im as f64) / norm;
            0.5 * (p * p + q * q).arg()
        } else {
            costas(p.arg())
        };
        let mut fll_hz = None;
        if let Some(previous) = self.previous {
            let cross = p * previous.conj();
            let error = costas(cross.arg()) / (TAU * dt);
            fll_hz = Some(error);
            let gain = if l2 {
                if self.elapsed < 500 { 0.25 } else { 0.05 }
            } else if self.elapsed < 500 {
                0.12
            } else {
                0.003
            };
            self.frequency += gain * error.clamp(-250., 250.);
        }
        self.frequency += (if l2 { 220. } else { 720. }) * phase * dt / TAU;
        self.doppler =
            (self.frequency + (if l2 { 22. } else { 40. }) * phase / TAU).clamp(-200000., 200000.);
        self.carrier_step = C::from_polar(1., (-TAU * self.doppler / self.fs) as f32);
        self.previous = Some(p);
        self.code_error = 0.5 * (self.early - self.late) / (self.early + self.late).max(1e-20);
        self.code_lock_error +=
            (self.code_error - self.code_lock_error) * if l2 { 0.15 } else { 0.02 };
        self.code_integral = (self.code_integral + 8. * self.code_error * dt).clamp(-200., 200.);
        let code_rate = 1_023_000.
            * (1. + self.doppler / if l2 { l2c::RF } else { 1_575_420_000. })
            + self.code_integral
            + 6. * self.code_error;
        self.code_step = code_rate / self.fs;
        let failed_cn0 = !self.cn0.is_some_and(|v| v >= 27.);
        let failed_carrier = self.carrier_lock <= 0.55;
        let failed_code = self.code_lock_error.abs() >= 0.3;
        let good = !failed_cn0 && !failed_carrier && !failed_code;
        let previously_confirmed = self.confirmed;
        if good {
            self.good_ms = self.good_ms.saturating_add(ms);
            self.bad = self.bad.saturating_sub(5 * ms);
        } else {
            self.good_ms = self.good_ms.saturating_sub(5 * ms);
            if self.elapsed > 1000 {
                self.bad += ms;
            }
        }
        // The detector is a leaky score (+1 / -5), not a consecutive
        // failure count. Preserve the first failed epoch of this episode
        // independently of the 50 ms trace decimation and UI refresh.
        self.confirmed |= self.good_ms >= 500;
        self.consecutive_bad = if good {
            0
        } else {
            self.consecutive_bad.saturating_add(1)
        };
        if self.bad == 0 {
            self.first_abnormal = None;
        }
        let first_failure = self.bad > 0 && self.first_abnormal.is_none();
        let declared = !self.lost && self.bad > 700;
        if !self.lost
            && (first_failure
                || declared
                || self.elapsed.is_multiple_of(50)
                || self.confirmed != previously_confirmed)
        {
            let observation = Observation {
                sample,
                prn: self.prn,
                state: if declared {
                    "lost"
                } else if self.good_ms >= 500 {
                    "tracking"
                } else {
                    "pull-in"
                },
                confirmed: self.confirmed,
                cn0: self.cn0,
                doppler_hz: self.doppler,
                carrier_phase_rad: self.carrier.arg(),
                code_phase_chips: self.phase,
                code_rate_hz: code_rate,
                dll_chips: self.code_error,
                pll_rad: phase,
                fll_hz,
                early: self.early,
                prompt_i: p.re,
                prompt_q: p.im,
                late: self.late,
                carrier_lock: self.carrier_lock,
                filtered_dll_chips: self.code_lock_error,
                bad_score: self.bad,
                consecutive_bad: self.consecutive_bad,
                good_score: self.good_ms,
                bit_sync: self.nav.selected.is_some(),
                edge_confidence: self.nav.edge_confidence,
                failed_cn0,
                failed_carrier,
                failed_code,
            };
            if first_failure {
                self.first_abnormal = Some(observation);
            }
            if declared {
                self.lost = true;
                trace.losses.push(Loss {
                    first_abnormal: self.first_abnormal.unwrap_or(observation),
                    declaration: observation,
                    reason: "bad score exceeded 700 after pull-in",
                });
            }
            if trace.observations.len() < 96 {
                trace.observations.push(observation);
            } else {
                trace.omitted += 1;
            }
        }
        self.nav.push(
            p.re,
            self.epoch_start,
            self.epoch,
            self.elapsed > 300 && good,
        );
        self.e = C::default();
        self.p = C::default();
        self.l = C::default();
        self.count = 0;
    }
    pub fn status(&self) -> ChannelStatus {
        ChannelStatus {
            sample: self.last_sample,
            code_epoch: self.epoch,
            prn: self.prn,
            state: if self.good_ms >= 500 {
                "tracking"
            } else {
                "pull-in"
            },
            cn0: self.cn0,
            doppler_hz: self.doppler,
            code_phase_chips: self.phase,
            code_error_chips: self.code_error,
            code_rate_hz: self.code_step * self.fs,
            carrier_lock: self.carrier_lock,
            lock_seconds: self.good_ms as f64 * 0.001,
            bit_sync: self.nav.selected.is_some(),
            bit_edge_confidence: self.nav.edge_confidence,
            valid_subframes: self.nav.valid,
            rejected_candidates: self.nav.rejected,
            tow: self.nav.transmit_tow(self.epoch, self.phase),
            gps_week: self.nav.transmit_week(self.epoch, self.phase),
            week_era_resolved: self.nav.transmit_week(self.epoch, self.phase).is_some()
                && (self.reference.is_some() || self.pilot.is_some()),
            ephemeris: self.nav.usable_ephemeris().is_some(),
            health: self.nav.health(),
            early: self.early,
            prompt: self.prompt,
            late: self.late,
            raw_bits: self.nav.raw_bits(),
            cl_epoch: self
                .pilot
                .as_ref()
                .and_then(|p| p.alignment)
                .map(|i| (i + self.epoch as usize) % l2c::PERIODS),
            last_rejected_cnav: self.nav.cnav.as_ref().and_then(|c| c.rejected.clone()),
            cl_contrast: self.pilot.as_ref().map(|p| p.contrast),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn carrier_normalization_is_independent_of_input_boundaries() {
        let peak = Peak {
            prn: 1,
            doppler_hz: 3510.,
            ..Default::default()
        };
        let mut whole = Channel::new(&peak, 2_400_000., 0, None);
        let mut tiny = Channel::new(&peak, 2_400_000., 0, None);
        let block = [C::new(0.11, -0.2); 65536];
        let mut trace = Diagnostics::new();
        whole.process(&block, 0, &mut trace);
        for (i, chunk) in block.chunks(251).enumerate() {
            tiny.process(chunk, (i * 251) as u64, &mut trace);
        }
        assert_eq!(whole.carrier, tiny.carrier);
        assert_eq!(whole.p, tiny.p);
    }
}
