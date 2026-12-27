use super::ca;
use rustfft::{Fft, FftPlanner, num_complex::Complex32 as C};
use serde::{Deserialize, Serialize};
use std::{f32::consts::TAU, sync::Arc};

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Peak {
    pub sample: u64,
    pub prn: u8,
    pub doppler_hz: f64,
    pub code_delay_chips: f64,
    pub metric: f64,
    pub secondary_ratio: f64,
    pub threshold: f64,
    pub accepted: bool,
    pub correlation: Vec<f32>,
    pub carrier_phase: f64,
}
pub struct Acquisition {
    n: usize,
    fs: f64,
    forward: Arc<dyn Fft<f32>>,
    inverse: Arc<dyn Fft<f32>>,
    codes: Vec<Vec<C>>,
    scratch: Vec<C>,
    power: Vec<f32>,
    correlations: Vec<Vec<C>>,
}
/// Family-wise Bonferroni bound for the noncoherent gamma statistic under
/// complex Gaussian noise. A fresh independent dwell and tracking must follow.
pub fn threshold(dwells: usize, cells: u64, pfa: f64) -> f64 {
    let target = pfa / cells.max(1) as f64;
    let tail = |v: f64| {
        let x = v * dwells as f64;
        let mut term = 1.;
        let mut sum = 1.;
        for i in 1..dwells {
            term *= x / i as f64;
            sum += term;
        }
        (-x).exp() * sum
    };
    let (mut lo, mut hi) = (1., 80.);
    for _ in 0..60 {
        let mid = (lo + hi) / 2.;
        if tail(mid) > target {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    hi
}
impl Acquisition {
    pub fn new(fs: f64) -> Self {
        let n = (fs / 1000.).round() as usize;
        let fs = n as f64 * 1000.;
        let mut planner = FftPlanner::new();
        let forward = planner.plan_fft_forward(n);
        let inverse = planner.plan_fft_inverse(n);
        let mut scratch = vec![
            C::default();
            forward
                .get_inplace_scratch_len()
                .max(inverse.get_inplace_scratch_len())
        ];
        let codes = (1..=32)
            .map(|prn| {
                let chips = ca::code(prn);
                let mut sampled: Vec<C> = (0..n)
                    .map(|i| {
                        C::new(
                            chips[(i as f64 * 1_023_000. / fs).floor() as usize % 1023],
                            0.,
                        )
                    })
                    .collect();
                forward.process_with_scratch(&mut sampled, &mut scratch);
                sampled.iter_mut().for_each(|v| *v = v.conj());
                sampled
            })
            .collect();
        Self {
            n,
            fs,
            forward,
            inverse,
            codes,
            scratch,
            power: vec![0.; n],
            correlations: vec![],
        }
    }
    /// One Doppler cell searches every code phase using a true length-N FFT;
    /// 2.4 MSPS uses N=2400, not an integer samples-per-chip approximation.
    pub fn evaluate(
        &mut self,
        prn: u8,
        samples: &[C],
        hz: f64,
        coherent: usize,
        dwells: usize,
        limit: f64,
    ) -> Peak {
        assert!(samples.len() >= self.n * coherent * dwells);
        self.power.fill(0.);
        self.correlations
            .resize_with(dwells, || vec![C::default(); self.n]);
        self.mix(samples, hz, coherent, dwells);
        for block in 0..dwells {
            let values = &mut self.correlations[block];
            for (value, code) in values.iter_mut().zip(&self.codes[prn as usize - 1]) {
                *value *= code;
            }
            self.inverse.process_with_scratch(values, &mut self.scratch);
            for (p, v) in self.power.iter_mut().zip(values) {
                *v /= self.n as f32;
                *p += v.norm_sqr();
            }
        }
        self.score(prn, hz, coherent, dwells, limit)
    }

    fn mix(&mut self, samples: &[C], hz: f64, coherent: usize, dwells: usize) {
        let step = C::from_polar(1., -TAU * (hz / self.fs) as f32);
        let mut oscillator = C::new(1., 0.);
        for block in 0..dwells {
            self.correlations[block].fill(C::default());
            for millisecond in 0..coherent {
                let offset = (block * coherent + millisecond) * self.n;
                for i in 0..self.n {
                    self.correlations[block][i] += samples[offset + i] * oscillator;
                    oscillator *= step;
                    if i & 1023 == 1023 {
                        oscillator /= oscillator.norm().max(1e-12);
                    }
                }
            }
            self.forward
                .process_with_scratch(&mut self.correlations[block], &mut self.scratch);
        }
    }

    // A shift of one FFT bin is an integer number of turns per ms.
    // Only the fractional Doppler offsets need separate forward transforms.
    pub(super) fn spectra(
        &mut self,
        prn: u8,
        samples: &[C],
        cfg: &super::Config,
        sets: usize,
    ) -> Vec<f32> {
        let mut values = Vec::new();
        for z in &self.codes[prn as usize - 1] {
            values.extend_from_slice(&[z.re, z.im]);
        }
        self.correlations
            .resize_with(cfg.noncoherent, || vec![C::default(); self.n]);
        for i in 0..sets {
            self.mix(
                samples,
                cfg.frequency_bias_hz - cfg.doppler_max_hz + i as f64 * cfg.doppler_step_hz,
                cfg.coherent_ms,
                cfg.noncoherent,
            );
            for z in self.correlations.iter().flatten() {
                values.extend_from_slice(&[z.re, z.im]);
            }
        }
        values
    }

    pub(super) fn correlated(
        &mut self,
        prn: u8,
        hz: f64,
        cfg: &super::Config,
        limit: f64,
        values: &[f32],
    ) -> Peak {
        self.power.fill(0.);
        self.correlations
            .resize_with(cfg.noncoherent, || vec![C::default(); self.n]);
        for (dest, src) in self
            .correlations
            .iter_mut()
            .zip(values.chunks_exact(2 * self.n))
        {
            for ((v, p), z) in dest
                .iter_mut()
                .zip(&mut self.power)
                .zip(src.chunks_exact(2))
            {
                *v = C::new(z[0], z[1]) / self.n as f32;
                *p += v.norm_sqr();
            }
        }
        self.score(prn, hz, cfg.coherent_ms, cfg.noncoherent, limit)
    }

    fn score(&self, prn: u8, hz: f64, coherent: usize, dwells: usize, limit: f64) -> Peak {
        let (index, peak) = self
            .power
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(i, v)| (i, *v))
            .unwrap();
        let guard = (self.fs / 1_023_000.).ceil() as usize;
        let mut noise = 0.;
        let mut count = 0;
        let mut secondary = 0f32;
        for (i, p) in self.power.iter().enumerate() {
            let distance = i.abs_diff(index).min(self.n - i.abs_diff(index));
            if distance > guard {
                noise += *p;
                count += 1;
                secondary = secondary.max(*p);
            }
        }
        let mean = (noise / count.max(1) as f32).max(1e-20);
        let metric = (peak / mean) as f64;
        let ratio = (peak / secondary.max(1e-20)) as f64;
        let a = self.power[(index + self.n - 1) % self.n];
        let b = self.power[(index + 1) % self.n];
        let denominator = a - 2. * peak + b;
        let fraction = if denominator.abs() > 1e-20 {
            (0.5 * (a - b) / denominator).clamp(-0.5, 0.5)
        } else {
            0.
        };
        let mut cross_sum = C::default();
        for m in 1..dwells {
            let cross = self.correlations[m][index] * self.correlations[m - 1][index].conj();
            // Navigation transitions affect at most one adjacent pair per
            // 20 ms. Circular averaging rejects those sign reversals without
            // introducing the 500 Hz ambiguity of a squared BPSK estimator.
            cross_sum += cross;
        }
        let residual = if cross_sum.norm_sqr() > 0. {
            (cross_sum.arg() / (TAU * coherent as f32 * 0.001)) as f64
        } else {
            0.
        };
        let duration = (coherent * dwells) as f64 * 0.001;
        let phase = self.correlations[dwells - 1][index].arg() as f64
            + std::f64::consts::TAU * (hz * duration + residual * coherent as f64 * 0.0005);
        let correlation = self
            .power
            .chunks(self.n.div_ceil(400))
            .map(|chunk| chunk.iter().copied().fold(0f32, f32::max) / mean)
            .collect();
        Peak {
            sample: 0,
            prn,
            doppler_hz: hz + residual,
            code_delay_chips: ((index as f64 + fraction as f64) * 1_023_000. / self.fs)
                .rem_euclid(1023.),
            metric,
            secondary_ratio: ratio,
            threshold: limit,
            accepted: metric.is_finite() && metric >= limit && ratio >= 1.5,
            correlation,
            carrier_phase: phase.rem_euclid(std::f64::consts::TAU),
        }
    }
}
