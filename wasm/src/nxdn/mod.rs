//! NXDN48 traffic receiver. Input is 48 kHz complex baseband from dsp_core.
//! All timing is measured in 48 kHz samples, independent of USB block boundaries.
mod coding;
mod fixture;
mod traffic;
use crate::dsp::{Fir, lowpass};
use coding::SYNC;
pub use fixture::NxdnTestSource;
use std::f32::consts::{PI, TAU};
use traffic::Traffic;
use wasm_bindgen::prelude::*;

const SPS: usize = 20;
const FRAME: usize = 192 * SPS;
const DELAY: usize = 40 + 5 * SPS;
fn matched_filter() -> Vec<f32> {
    let mut taps: Vec<_> = (0..=10 * SPS)
        .map(|i| {
            let t = i.abs_diff(5 * SPS) as f32 / SPS as f32;
            if t == 0. {
                return 0.8 + 0.8 / PI;
            }
            if t == 1.25 {
                return 0.2 / 2f32.sqrt()
                    * ((1. + 2. / PI) * (PI * t).sin() + (1. - 2. / PI) * (PI * t).cos());
            }
            ((0.8 * PI * t).sin() + 0.8 * t * (1.2 * PI * t).cos())
                / (PI * t * (1. - (0.8 * t).powi(2)))
        })
        .collect();
    let sum: f32 = taps.iter().sum();
    for h in &mut taps {
        *h /= sum;
    }
    taps
}

// Fit frequency offset and deviation to the known 20-bit sync word.
// A valid LICH and slow-channel CRC are still required to report a frame.
fn fit(x: &[f32]) -> Option<(f32, f32, f32)> {
    let mut sum = 0.;
    let mut dot = 0.;
    let mut power = 0.;
    for (i, s) in SYNC.iter().enumerate() {
        let v = x[i * SPS];
        sum += v;
        dot += s * v;
        power += v * v;
    }
    let shift = sum * 0.1;
    let unit = dot / 74.;
    if !(190.0..470.0).contains(&unit) || shift.abs() > 1350. {
        return None;
    }
    let residual = (power - shift * sum - unit * dot) / (unit * unit);
    (residual < 6.).then_some((residual, shift, unit))
}

#[wasm_bindgen]
pub struct NxdnReceiver {
    i: Fir,
    q: Fir,
    prev: (f32, f32),
    rrc: Fir,
    buf: Vec<f32>,
    base: u64,
    traffic: Traffic,
    rejected: u32,
}

#[wasm_bindgen]
impl NxdnReceiver {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        let taps = lowpass(81, 2600., 48000.);
        Self {
            i: Fir::new(taps.clone()),
            q: Fir::new(taps),
            prev: (0., 0.),
            rrc: Fir::new(matched_filter()),
            buf: Vec::with_capacity(FRAME + 2048),
            base: 0,
            traffic: Traffic::default(),
            rejected: 0,
        }
    }
    #[wasm_bindgen(getter)]
    pub fn rejected(&self) -> u32 {
        self.rejected
    }

    pub fn process(&mut self, iq: &[f32]) -> String {
        for pair in iq.chunks_exact(2) {
            self.i.push(pair[0]);
            self.q.push(pair[1]);
            let (i, q) = (self.i.value(), self.q.value());
            let (a, b) = self.prev;
            self.prev = (i, q);
            self.rrc
                .push((q * a - i * b).atan2(i * a + q * b) * (48000. / TAU));
            self.buf.push(self.rrc.value());
        }
        let mut frames = Vec::new();
        let mut pos = 0;
        while pos + FRAME + SPS <= self.buf.len() {
            if fit(&self.buf[pos..]).is_none() {
                pos += 2;
                continue;
            }
            let (offset, (_, shift, unit)) = (0..=SPS)
                .filter_map(|i| fit(&self.buf[pos + i..]).map(|fit| (i, fit)))
                .min_by(|a, b| a.1.0.total_cmp(&b.1.0))
                .unwrap();
            pos += offset;
            let values = std::array::from_fn(|i| (self.buf[pos + (i + 10) * SPS] - shift) / unit);
            let at = (self.base + pos as u64).saturating_sub(DELAY as u64);
            if let Some(frame) = self.traffic.decode(at, &values) {
                frames.push(frame);
                pos += FRAME - SPS;
            } else {
                self.rejected += 1;
                pos += SPS;
            }
        }
        self.buf.drain(..pos);
        self.base += pos as u64;
        if frames.is_empty() {
            String::new()
        } else {
            serde_json::to_string(&frames).unwrap()
        }
    }
}
impl Default for NxdnReceiver {
    fn default() -> Self {
        Self::new()
    }
}
