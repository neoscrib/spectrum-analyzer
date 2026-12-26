//! Streaming GOES HRIT receiver. No per-block loop/filter resets.
mod frames;
use frames::Framer;
use rustfft::{Fft, FftDirection, algorithm::Radix4, num_complex::Complex32 as C};
use std::f32::consts::{PI, TAU};
use wasm_bindgen::prelude::*;

const SYMBOLS: f32 = 927_000.0;
const PHASES: usize = 64;
const FFT: usize = 4096;
const MAX_OFFSET: f32 = 120000.0 * TAU / SYMBOLS;
const ZERO: C = C::new(0., 0.);
fn phasor(a: f32) -> C {
    let (s, c) = a.sin_cos();
    C::new(c, s)
}

// Root raised cosine pulse with NOAA's 0.30 roll-off, in symbol periods.
fn rrc(t: f32) -> f32 {
    let b = 0.3;
    if t.abs() < 0.0001 {
        return 1. + b * (4. / PI - 1.);
    }
    if (4. * b * t.abs() - 1.).abs() < 0.0001 {
        let (s, c) = (PI / (4. * b)).sin_cos();
        return b / 2f32.sqrt() * ((1. + 2. / PI) * s + (1. - 2. / PI) * c);
    }
    ((PI * t * (1. - b)).sin() + 4. * b * t * (PI * t * (1. + b)).cos())
        / (PI * t * (1. - (4. * b * t).powi(2)))
}

#[wasm_bindgen]
pub struct GoesReceiver {
    format: u8,
    dc: C,
    shift: C,
    step: C,
    mix: bool,
    taps: Vec<f32>,
    ring: Vec<C>,
    index: usize,
    sps: f32,
    delay: f32,
    drift: f32,
    prev: C,
    mid: C,
    midpoint: bool,
    power: f32,
    phase: f32,
    freq: f32,
    quality: f32,
    spectrum: Vec<C>,
    search: usize,
    cloud: Vec<f32>,
    frames: Framer,
}

#[wasm_bindgen]
impl GoesReceiver {
    #[wasm_bindgen(constructor)]
    pub fn new(rate: u32, offset: f32, format: u8) -> Result<GoesReceiver, JsError> {
        if !(1_500_000..=6_000_000).contains(&rate)
            || !offset.is_finite()
            || offset.abs() + 602_500. > rate as f32 / 2.
            || format > 2
        {
            return Err(JsError::new(
                "GOES needs 1.5–6 MSPS with the entire 1.205 MHz signal in the capture.",
            ));
        }
        let sps = rate as f32 / SYMBOLS;
        let n = 2 * (4. * sps).ceil() as usize + 1;
        let mut taps = Vec::with_capacity(n * PHASES);
        for p in 0..PHASES {
            for j in 0..n {
                taps.push(rrc((j as f32 - (n / 2) as f32 + p as f32 / PHASES as f32) / sps) / sps);
            }
        }
        Ok(Self {
            format,
            dc: ZERO,
            shift: phasor(0.),
            step: phasor(-TAU * offset / rate as f32),
            mix: offset != 0.,
            taps,
            ring: vec![ZERO; n * 2],
            index: 0,
            sps,
            delay: 0.,
            drift: 0.,
            prev: ZERO,
            mid: ZERO,
            midpoint: false,
            power: 0.,
            phase: 0.,
            freq: 0.,
            quality: 0.,
            spectrum: Vec::with_capacity(FFT),
            search: 0,
            cloud: Vec::with_capacity(512),
            frames: Framer::new(),
        })
    }
    pub fn process(&mut self, bytes: &[u8]) -> Vec<u8> {
        self.cloud.clear();
        match self.format {
            0 => {
                for s in bytes.chunks_exact(2) {
                    self.sample(C::new(s[0] as f32 - 127.5, s[1] as f32 - 127.5));
                }
            }
            1 => {
                for s in bytes.chunks_exact(4) {
                    self.sample(C::new(
                        i16::from_le_bytes([s[0], s[1]]) as f32,
                        i16::from_le_bytes([s[2], s[3]]) as f32,
                    ));
                }
            }
            _ => {
                for s in bytes.chunks_exact(8) {
                    let v = C::new(
                        f32::from_le_bytes(s[..4].try_into().unwrap()),
                        f32::from_le_bytes(s[4..].try_into().unwrap()),
                    );
                    if v.norm_sqr() < 1e18 {
                        self.sample(v);
                    } else {
                        self.sample(ZERO);
                    }
                }
            }
        }
        self.frames.take(bytes.is_empty())
    }
    pub fn constellation(&self) -> Vec<f32> {
        self.cloud.clone()
    }
    pub fn carrier_hz(&self) -> f32 {
        self.freq * SYMBOLS / TAU
    }
    pub fn quality(&self) -> f32 {
        self.quality
    }
    pub fn locked(&self) -> bool {
        self.frames.locked
    }
    pub fn valid(&self) -> u32 {
        self.frames.good
    }
    pub fn rejected(&self) -> u32 {
        self.frames.bad
    }
    pub fn corrected(&self) -> u32 {
        self.frames.corrected
    }
    pub fn viterbi_errors(&self) -> u32 {
        self.frames.flips
    }
}
impl GoesReceiver {
    fn sample(&mut self, mut x: C) {
        self.dc += (x - self.dc) * 0.0003;
        x -= self.dc;
        if self.mix {
            x *= self.shift;
            self.shift *= self.step;
            self.shift *= 1.5 - 0.5 * self.shift.norm_sqr();
        }
        let n = self.ring.len() / 2;
        self.ring[self.index] = x;
        self.ring[self.index + n] = x;
        self.index += 1;
        if self.index == n {
            self.index = 0;
        }
        // Polyphase matched filter evaluated directly at Gardner's half-symbol times.
        self.delay -= 1.;
        while self.delay <= 0. {
            let p = ((-self.delay * PHASES as f32) as usize).min(PHASES - 1) * n;
            let mut y = ZERO;
            for (&a, &v) in self.taps[p..p + n]
                .iter()
                .zip(&self.ring[self.index..self.index + n])
            {
                y += v * a;
            }
            self.delay += self.sps * (0.5 + self.drift);
            self.midpoint = !self.midpoint;
            if self.midpoint {
                self.mid = y;
                continue;
            }
            self.power += 0.002 * (y.norm_sqr() - self.power);
            let inv = 1. / self.power.max(1e-16);
            let timing = (((self.prev - y) * self.mid.conj()).re * inv).clamp(-2., 2.);
            self.prev = y;
            self.drift = (self.drift + timing * 0.0000008).clamp(-0.0002, 0.0002);
            self.delay += self.sps * 0.002 * timing;
            self.symbol(y * inv.sqrt());
        }
    }
    fn symbol(&mut self, x: C) {
        // Squaring discards the BPSK sign. A short FFT gives the Costas loop
        // a coarse frequency and phase even with tens of kHz of tuner error.
        if self.search == 0 {
            self.spectrum.push(x * x);
            if self.spectrum.len() == FFT {
                let fft = Radix4::new(FFT, FftDirection::Forward);
                fft.process(&mut self.spectrum);
                let mut best = 16. * FFT as f32;
                for (k, &value) in self.spectrum.iter().enumerate() {
                    let bin = if k > FFT / 2 {
                        k as f32 - FFT as f32
                    } else {
                        k as f32
                    };
                    let f = bin * PI / FFT as f32;
                    if f.abs() < MAX_OFFSET && value.norm_sqr() > best {
                        self.freq = f;
                        self.phase = value.im.atan2(value.re) * 0.5 - f;
                        best = value.norm_sqr();
                    }
                }
                self.spectrum.clear();
                self.search = 100_000;
            }
        } else if !self.frames.locked {
            self.search -= 1;
        }
        let z = x * phasor(-self.phase);
        let error = (z.im * z.re.signum()).clamp(-1., 1.);
        self.freq = (self.freq + 0.000015 * error).clamp(-MAX_OFFSET, MAX_OFFSET);
        self.phase += self.freq + 0.008 * error;
        if self.phase > PI {
            self.phase -= TAU;
        }
        if self.phase < -PI {
            self.phase += TAU;
        }
        self.quality += 0.0005 * (z.re * z.re - z.im * z.im - self.quality);
        if self.cloud.len() < 512 {
            self.cloud.extend_from_slice(&[z.re, z.im]);
        }
        self.frames.push((z.re * 64.).clamp(-127., 127.) as i8);
    }
}

// Each Rice-coded HRIT packet starts a new scanline. Decode the padded
// reference interval and remove padding, including for >4096-pixel ABI rows.
#[wasm_bindgen]
pub fn rice_line(input: &[u8], width: u32, block: u16, options: u16) -> Vec<u8> {
    use fieldglass_aec::{Flags, Params, decode_to_bytes};
    if !(1..=16384).contains(&width) || block == 0 {
        return vec![];
    }
    let flags = if options & 32 != 0 {
        Flags::PREPROCESS
    } else {
        Flags::MSB
    };
    let rsi = width.div_ceil(block as u32) as u16;
    let Ok(params) = Params::new(8, block, rsi, flags) else {
        return vec![];
    };
    let mut out = vec![0; rsi as usize * block as usize];
    if decode_to_bytes(input, &params, &mut out).is_err() {
        return vec![];
    }
    out.truncate(width as usize);
    out
}

#[wasm_bindgen]
pub fn inflate_emwin(input: &[u8], size: usize) -> Vec<u8> {
    if size == 0 || size > 8 * 1024 * 1024 {
        return vec![];
    }
    miniz_oxide::inflate::decompress_to_vec_with_limit(input, size).unwrap_or_default()
}
