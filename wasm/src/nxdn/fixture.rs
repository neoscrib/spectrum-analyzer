//! Deterministic over-the-air test frames. No recorded radio traffic.
use super::{
    SPS, SYNC,
    coding::{checksum, parity, whitening},
    matched_filter,
};
use std::f64::consts::TAU;
use wasm_bindgen::prelude::*;

fn encode(
    bytes: &[u8],
    bits: usize,
    rows: usize,
    puncture: (usize, usize),
    crc: (usize, u32),
) -> Vec<u8> {
    let mut src: Vec<u8> = (0..bits).map(|i| bytes[i / 8] >> (7 - i % 8) & 1).collect();
    let check = checksum(&src, crc.0, crc.1);
    src.extend((0..crc.0).rev().map(|i| ((check >> i) & 1) as u8));
    let mut state = 0;
    let mut coded = vec![];
    for bit in src.into_iter().chain([0; 4]) {
        state = (state << 1 | bit as usize) & 31;
        coded.extend([parity(state, 25), parity(state, 23)]);
    }
    let data: Vec<_> = coded
        .into_iter()
        .enumerate()
        .filter_map(|(j, b)| (j % puncture.0 != puncture.1).then_some(b))
        .collect();
    let cols = data.len() / rows;
    (0..data.len())
        .map(|i| data[i / cols + (i % cols) * rows])
        .collect()
}

fn signal(out: &mut Vec<f32>, lich: u8, sacch: [u8; 4], msg: [u8; 10], slot: [u8; 9]) {
    out.extend(SYNC.map(|v| v * 350.));
    let mut bits = Vec::new();
    for i in (0..8).rev() {
        bits.extend([(lich >> i) & 1, 1]);
    }
    bits.extend(encode(&sacch, 26, 12, (6, 5), (6, 0x27)));
    for mask in [8, 4] {
        if lich & mask == 0 {
            bits.extend(encode(&msg, 80, 16, (4, 1), (12, 0x80f)));
        } else {
            for b in slot.repeat(2) {
                bits.extend((0..8).rev().map(|i| b >> i & 1));
            }
        }
    }
    assert_eq!(bits.len(), 364);
    for (pair, flip) in bits.chunks_exact(2).zip(whitening()) {
        let sign = if pair[0] ^ flip == 0 { 1. } else { -1. };
        out.push(sign * (350. + 700. * pair[1] as f32));
    }
}

fn test_symbols(ran: u8) -> Vec<f32> {
    let mut out = vec![0.; 192];
    for (index, tone) in [
        [0x8a, 0xae, 0x8e, 0xe9, 0x46, 0xe4, 0x40, 0x04, 0x4e],
        [0xb8, 0x8c, 0x8c, 0xeb, 0x70, 0xc4, 0x40, 0x04, 0x4a],
        [0; 9],
    ]
    .into_iter()
    .enumerate()
    {
        let mut msg = [1, 0, 32, 3, 233 + index as u8, 0, 42, 0, 0, 0];
        if index == 2 {
            msg[7] = 0x40;
            msg[6] = 99;
        }
        signal(&mut out, 0x43, [ran, 0, 0, 0], msg, tone);
        for _ in 0..14 {
            signal(&mut out, 0x6e, [ran, 0, 0, 0], msg, tone);
        }
        msg[0] = 8;
        signal(&mut out, 0x43, [ran, 0, 0, 0], msg, tone);
        out.extend([0.; 192 * 3]);
    }
    out
}

#[wasm_bindgen]
pub struct NxdnTestSource {
    hz: Vec<f32>,
    sample: usize,
    phase: f64,
}

#[wasm_bindgen]
impl NxdnTestSource {
    #[wasm_bindgen(constructor)]
    pub fn new(ran: Option<u8>) -> Self {
        let symbols = test_symbols(ran.unwrap_or(12) & 63);
        let taps = matched_filter();
        let mut hz = vec![0.; symbols.len() * SPS];
        for (n, value) in symbols.into_iter().enumerate() {
            for (i, tap) in taps.iter().enumerate() {
                if let Some(v) = hz.get_mut(n * SPS + i) {
                    *v += value * tap * SPS as f32;
                }
            }
        }
        Self {
            hz,
            sample: 0,
            phase: 0.,
        }
    }
    pub fn process(&mut self, center: f64, count: usize) -> Vec<u8> {
        let mut samples = Vec::with_capacity(2 * count);
        for _ in 0..count {
            let offset = 438_500_000. - center + self.hz[self.sample / 50] as f64;
            self.sample = (self.sample + 1) % (self.hz.len() * 50);
            self.phase = (self.phase + offset * TAU / 2_400_000.) % TAU;
            let (q, i) = self.phase.sin_cos();
            samples.extend([i, q].map(|v| (128. + v * 85.).round() as u8));
        }
        samples
    }
}

impl Default for NxdnTestSource {
    fn default() -> Self {
        Self::new(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nxdn::traffic::Traffic;
    const CALL: [u8; 10] = [1, 0, 32, 3, 233, 0, 42, 0, 0, 0];
    fn frame(lich: u8, sacch: [u8; 4]) -> [f32; 182] {
        let mut samples = Vec::new();
        signal(&mut samples, lich, sacch, CALL, [0x35; 9]);
        std::array::from_fn(|i| samples[10 + i] / 350.)
    }

    #[test]
    fn stolen_halves_have_the_correct_sample_offset() {
        for (lich, offset) in [(0x47, 1920), (0x4b, 0)] {
            let f = Traffic::default()
                .decode(0, &frame(lich, [12, 0, 0, 0]))
                .unwrap();
            assert_eq!(f.facch, 1);
            assert_eq!(f.offset, offset);
            assert_eq!(f.voice, vec![0x35; 18]);
        }
    }

    #[test]
    fn late_entry_requires_contiguous_valid_fragments_on_one_ran() {
        let mut traffic = Traffic::default();
        for part in 0..4 {
            let mut sacch = [12 | (3 - part as u8) << 6, 0, 0, 0];
            for bit in 0..18 {
                let idx = part * 18 + bit;
                sacch[1 + bit / 8] |= ((CALL[idx / 8] >> (7 - idx % 8)) & 1) << (7 - bit % 8);
            }
            let f = traffic
                .decode(part as u64 * 3840, &frame(0x6e, sacch))
                .unwrap();
            assert_eq!(f.voice.len(), if part == 3 { 36 } else { 0 });
        }
        assert!(
            traffic
                .decode(4 * 3840, &frame(0x6e, [13, 0, 0, 0]))
                .unwrap()
                .voice
                .is_empty()
        );
        traffic
            .decode(5 * 3840, &frame(0x43, [12, 0, 0, 0]))
            .unwrap();
        let mut damaged = frame(0x6e, [12, 0, 0, 0]);
        damaged[8..38].fill(0.);
        assert!(traffic.decode(6 * 3840, &damaged).is_none());
        assert!(
            traffic
                .decode(7 * 3840, &frame(0x6e, [12, 0, 0, 0]))
                .unwrap()
                .voice
                .is_empty()
        );
    }

    #[test]
    fn call_gate() {
        let mut traffic = Traffic::default();
        let mut count = 0;
        for (i, block) in test_symbols(12).chunks_exact(192).enumerate() {
            let sym = std::array::from_fn(|n| block[10 + n] / 350.);
            if let Some(frame) = traffic.decode((i * 3840) as u64, &sym) {
                if !frame.voice.is_empty() {
                    assert!(i < 38);
                    assert_eq!(frame.ran, 12);
                    assert_eq!(frame.voice.len(), 36);
                    count += 1;
                }
            }
        }
        assert_eq!(count, 28);
    }
}
