//! Linear PCPS. Each 40 ms transform contains a complete CM symbol at
//! every possible alignment. Zero padding the local sequence prevents a
//! symbol change in the middle of a circular correlation from hiding a peak.
use super::{Config, acquisition::Peak, l2c};
use rustfft::{Fft, FftPlanner, num_complex::Complex32 as C};
use std::{f64::consts::TAU, sync::Arc};

pub struct CmSearch {
    n: usize,
    fs: f64,
    forward: Arc<dyn Fft<f32>>,
    inverse: Arc<dyn Fft<f32>>,
    scratch: Vec<C>,
    reference: Vec<C>,
    cm: Vec<f32>,
    prn: u8,
    spectra: Vec<Vec<C>>,
    work: Vec<C>,
    power: Vec<f32>,
}
impl CmSearch {
    pub fn new(fs: f64) -> Self {
        let n = (fs / 1000.).round() as usize * 20;
        let mut planner = FftPlanner::new();
        let forward = planner.plan_fft_forward(2 * n);
        let inverse = planner.plan_fft_inverse(2 * n);
        let scratch = vec![
            C::default();
            forward
                .get_inplace_scratch_len()
                .max(inverse.get_inplace_scratch_len())
        ];
        Self {
            n,
            fs: n as f64 * 50.,
            forward,
            inverse,
            scratch,
            reference: vec![C::default(); n * 2],
            prn: 0,
            cm: vec![],
            spectra: vec![],
            work: vec![C::default(); 2 * n],
            power: vec![0.; n],
        }
    }
    fn prepare(&mut self, prn: u8, input: &[C], dwells: usize, base: f64, sets: usize) {
        let n = self.n;
        if prn != self.prn {
            self.prn = prn;
            self.cm = l2c::replica(prn);
            self.reference.fill(C::default());
            for i in 0..n {
                self.reference[i].re = self.cm[i * l2c::SLOTS / n];
            }
            self.forward
                .process_with_scratch(&mut self.reference, &mut self.scratch);
            for c in &mut self.reference {
                c.im = -c.im
            }
        }
        // One forward transform per fractional bin, shared by all integer shifts.
        self.spectra
            .resize_with(sets * dwells, || vec![C::default(); 2 * n]);
        for (i, x) in self.spectra.iter_mut().enumerate() {
            let hz = base + (i / dwells) as f64 * 12.5;
            let step = C::from_polar(1., (-TAU * hz / self.fs) as f32);
            let mut z = C::new(1., 0.);
            for (k, (v, s)) in x.iter_mut().zip(&input[i % dwells * n..]).enumerate() {
                *v = *s * z;
                z *= step;
                if k & 1023 == 1023 {
                    z /= z.norm().max(1e-12)
                }
            }
            self.forward.process_with_scratch(x, &mut self.scratch);
        }
    }
    pub fn evaluate(
        &mut self,
        prn: u8,
        data: &[C],
        cfg: &Config,
        bin: usize,
        hz: f64,
        threshold: f64,
    ) -> Peak {
        let checking = bin >= cfg.bins();
        let sets = if !checking && cfg.doppler_step_hz == 12.5 {
            2
        } else {
            1
        };
        let d = cfg.noncoherent;
        if bin == 0 || checking {
            self.prepare(prn, data, d, hz, sets)
        }
        let shift = if checking { 0 } else { bin / sets };
        self.power.fill(0.);
        for j in 0..d {
            let x = &self.spectra[(bin % sets) * d + j];
            let shift = shift % x.len();
            for ((y, a), b) in self
                .work
                .iter_mut()
                .zip(&self.reference)
                .zip(x[shift..].iter().chain(&x[..shift]))
            {
                *y = *a * *b;
            }
            self.inverse
                .process_with_scratch(&mut self.work, &mut self.scratch);
            for (p, v) in self.power.iter_mut().zip(&self.work) {
                *p += v.norm_sqr();
            }
        }
        self.score(prn, data, d, hz, threshold)
    }
    pub(super) fn spectra(&mut self, prn: u8, data: &[C], cfg: &Config, sets: usize) -> Vec<f32> {
        self.prepare(
            prn,
            data,
            cfg.noncoherent,
            cfg.frequency_bias_hz - cfg.doppler_max_hz,
            sets,
        );
        let mut values = Vec::new();
        for z in self.reference.iter().chain(self.spectra.iter().flatten()) {
            values.extend_from_slice(&[z.re, z.im]);
        }
        values
    }

    pub(super) fn correlated(
        &mut self,
        prn: u8,
        data: &[C],
        hz: f64,
        threshold: f64,
        values: &[f32],
    ) -> Peak {
        self.power.fill(0.);
        let d = values.len() / (self.n * 2);
        for row in values.chunks_exact(2 * self.n) {
            for (p, z) in self.power.iter_mut().zip(row.chunks_exact(2)) {
                *p += z[0] * z[0] + z[1] * z[1];
            }
        }
        self.score(prn, data, d, hz, threshold)
    }

    fn score(&self, prn: u8, data: &[C], d: usize, hz: f64, threshold: f64) -> Peak {
        let n = self.n;
        let (idx, &max) = self
            .power
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .unwrap();
        let guard = (self.fs / 1_023_000.).ceil() as usize;
        let (mut noise, mut second) = (0f64, 0f32);
        for (i, &v) in self.power.iter().enumerate() {
            let delta = i.abs_diff(idx);
            if delta.min(n - delta) > guard {
                noise += v as f64;
                second = second.max(v);
            }
        }
        let mean = (noise / (n - 2 * guard - 1) as f64).max(1e-20);
        let metric = max as f64 / mean;
        let ratio = max as f64 / (second as f64).max(1e-20);
        let left = self.power[(idx + n - 1) % n];
        let right = self.power[(idx + 1) % n];
        let fraction = if max > 0. {
            (0.5 * (right - left) / (2. * max - left - right).max(f32::MIN_POSITIVE))
                .clamp(-0.5, 0.5) as f64
        } else {
            0.
        };
        let mut peak = Peak {
            prn,
            metric,
            threshold,
            secondary_ratio: ratio,
            code_delay_chips: ((idx as f64 + fraction) * l2c::SLOTS as f64 / n as f64)
                .rem_euclid(l2c::SLOTS as f64),
            accepted: metric >= threshold && ratio >= 1.45,
            doppler_hz: hz,
            correlation: self
                .power
                .chunks(n.div_ceil(400))
                .map(|s| (s.iter().copied().fold(0., f32::max) as f64 / mean) as f32)
                .collect(),
            ..Default::default()
        };
        if !peak.accepted {
            return peak;
        }
        // The two halves belong to the same data symbol. Their phase slope
        // removes sub-bin Doppler without assuming the next symbol's sign.
        let mut cross = C::default();
        let mut last = C::default();
        let step = C::from_polar(1., (-TAU * hz / self.fs) as f32);
        for j in 0..d {
            let mut halves = [C::default(); 2];
            let mut z = C::new(1., 0.);
            for (i, &v) in data[idx + j * n..][..n].iter().enumerate() {
                halves[2 * i / n] += v * z * self.cm[i * l2c::SLOTS / n];
                z *= step;
                if i & 1023 == 1023 {
                    z /= z.norm().max(1e-12)
                }
            }
            cross += halves[1] * halves[0].conj();
            last = halves[0] + halves[1];
        }
        let residual = cross.arg() as f64 / (TAU * 0.01);
        peak.doppler_hz += residual;
        let to_end = 0.04 - idx as f64 / self.fs;
        peak.carrier_phase =
            (last.arg() as f64 + TAU * (hz * to_end + residual * (to_end - 0.01))).rem_euclid(TAU);
        peak.code_delay_chips = (peak.code_delay_chips
            - (to_end - 0.01 + 0.01 * (d - 1) as f64) * 1_023_000. * peak.doppler_hz / l2c::RF)
            .rem_euclid(l2c::SLOTS as f64);
        peak
    }
}
