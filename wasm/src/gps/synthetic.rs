//! Generated, local IQ only: one spread-spectrum PRN below the noise
//! floor, arbitrary carrier/code phase, a small code-clock error and an outage.
//! L1 carries PRBS. L2 carries valid CNAV default pages, with no orbit or fix.
use super::{ca, cnav, l2c};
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
    l2: Option<L2Test>,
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
            l2: None,
        }
    }
    pub fn process(&mut self, center: f64, count: usize) -> Vec<u8> {
        let count = count.min(65536);
        let fs = 2_400_000.;
        let l2 = (center - l2c::RF).abs() < 4e6;
        let rf = if l2 { l2c::RF } else { 1_575_420_000. };
        if l2 && self.l2.is_none() {
            self.l2 = Some(L2Test::new());
        }
        let offset = rf - center + 1250.;
        let step = C::from_polar(1., (std::f64::consts::TAU * offset / fs) as f32);
        let code_step = 1_023_000. * (1. + 1250. / rf + 0.25e-6) / fs;
        let mut out = Vec::with_capacity(count * 2);
        for i in 0..count {
            if !l2 && self.samples.is_multiple_of(48000) {
                let bit = ((self.nav >> 14) ^ (self.nav >> 13)) & 1;
                self.nav = ((self.nav << 1) & 32767) | bit;
                self.sign = if bit == 0 { 1. } else { -1. };
            }
            let active = (if l2 {
                self.samples % 96_000_000 < 91_200_000
            } else {
                self.samples % 24_000_000 < 19_200_000
            }) && offset.abs() < 1_100_000.;
            let amplitude = if active {
                if l2 {
                    self.l2.as_ref().unwrap().chip(self.phase as usize) * 2.5
                } else {
                    2. * self.chips[self.phase as usize] * self.sign
                }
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
            let period = if l2 { l2c::SLOTS as f64 } else { 1023. };
            if self.phase >= period {
                self.phase -= period;
                if l2 {
                    self.l2.as_mut().unwrap().next();
                }
            }
            self.samples += 1;
        }
        out
    }
}

struct L2Test {
    cm: Vec<i8>,
    cl: Vec<i8>,
    epoch: usize,
    reg: u8,
    symbols: [f32; 600],
}
impl L2Test {
    fn new() -> Self {
        let mut s = Self {
            cm: l2c::code(1, false),
            cl: l2c::code(1, true),
            epoch: 0,
            reg: 0,
            symbols: [0.; 600],
        };
        s.page();
        s
    }
    fn chip(&self, k: usize) -> f32 {
        if k.is_multiple_of(2) {
            self.cm[k / 2] as f32 * self.symbols[self.epoch % 600]
        } else {
            self.cl[self.epoch % 75 * l2c::CM + k / 2] as f32
        }
    }
    fn next(&mut self) {
        self.epoch += 1;
        if self.epoch.is_multiple_of(600) {
            self.page()
        }
    }
    fn page(&mut self) {
        let mut bits = [0; 300];
        let tow = ((self.epoch / 600 + 1) * 2) % 100800;
        let head = (0x8bu64 << 30) | (1 << 24) | ((tow as u64) << 1);
        for (i, b) in bits[..38].iter_mut().enumerate() {
            *b = ((head >> (37 - i)) & 1) as u8;
        }
        for (i, b) in bits[38..276].iter_mut().enumerate() {
            *b = 1 - (i & 1) as u8;
        }
        let crc = cnav::crc24q(&bits[..276]);
        for (i, b) in bits[276..].iter_mut().enumerate() {
            *b = ((crc >> (23 - i)) & 1) as u8;
        }
        for (i, b) in bits.into_iter().enumerate() {
            self.reg = (self.reg << 1) | b;
            for (j, g) in [79u8, 109].iter().enumerate() {
                self.symbols[2 * i + j] = 1. - 2. * ((self.reg & g).count_ones() & 1) as f32;
            }
        }
    }
}

impl Default for GpsTestSource {
    fn default() -> Self {
        Self::new()
    }
}
