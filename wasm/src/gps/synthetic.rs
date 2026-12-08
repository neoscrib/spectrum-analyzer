//! Explicit acquisition-only test RF: one spread-spectrum PRN below the noise
//! floor, arbitrary carrier/code phase, a small code-clock error and an outage.
//! It contains PRBS bits, not valid LNAV ephemeris or an invented position.
use super::ca;
use rustfft::num_complex::Complex32 as C;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct GpsTestSource {
    samples: u64,
    phase: f64,
    carrier: C,
    chips: [f32; 1023],
    rng: u32,
    nav: u16,
    sign: f32,
}
impl GpsTestSource {
    fn random(&mut self) -> f32 {
        self.rng = self.rng.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.rng >> 8) as f32 / 16_777_216.
    }
}
#[wasm_bindgen]
impl GpsTestSource {
    #[wasm_bindgen(constructor)]
    pub fn new() -> GpsTestSource {
        Self {
            samples: 0,
            phase: 235.25,
            carrier: C::from_polar(1., 1.1),
            chips: ca::code(1),
            rng: 0x1234abcd,
            nav: 0x5acd,
            sign: 1.,
        }
    }
    pub fn process(&mut self, center: f64, count: usize) -> Vec<u8> {
        let count = count.min(65536);
        let fs = 2_400_000.;
        let offset = 1_575_420_000. - center + 1250.;
        let step = C::from_polar(1., (std::f64::consts::TAU * offset / fs) as f32);
        let code_step = 1_023_000. * (1. + 1250. / 1_575_420_000. + 0.25e-6) / fs;
        let mut out = Vec::with_capacity(count * 2);
        for i in 0..count {
            if self.samples % 48000 == 0 {
                let bit = ((self.nav >> 14) ^ (self.nav >> 13)) & 1;
                self.nav = ((self.nav << 1) & 32767) | bit;
                self.sign = if bit == 0 { 1. } else { -1. };
            }
            let active = self.samples % 24_000_000 < 19_200_000 && offset.abs() < 1_100_000.;
            let amplitude = if active {
                2. * self.chips[self.phase as usize] * self.sign
            } else {
                0.
            };
            let re = 127.5
                + amplitude * self.carrier.re
                + 32. * (self.random() + self.random() + self.random() - 1.5);
            let im = 127.5
                + amplitude * self.carrier.im
                + 32. * (self.random() + self.random() + self.random() - 1.5);
            out.push(re.round().clamp(0., 255.) as u8);
            out.push(im.round().clamp(0., 255.) as u8);
            self.carrier *= step;
            if i & 1023 == 1023 {
                self.carrier /= self.carrier.norm().max(1e-12);
            }
            self.phase += code_step;
            if self.phase >= 1023. {
                self.phase -= 1023.;
            }
            self.samples += 1;
        }
        out
    }
}
