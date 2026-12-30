//! DMR, NXDN48 and P25 Phase II use the same 72-bit AMBE+2 channel coding.
//! Keep prediction and error concealment local to one call.
use p25::ambe::{Ambe2Decoder, FrameOutcome, decode_frame};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Default)]
pub struct DmrVocoder {
    decoder: Ambe2Decoder,
    concealed: u32,
}

#[wasm_bindgen]
impl DmrVocoder {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    #[wasm_bindgen(getter)]
    pub fn concealed(&self) -> u32 {
        self.concealed
    }

    /// Three over-air voice slots per 60 ms burst. Output is mono 8 kHz.
    pub fn decode(&mut self, burst: &[u8]) -> Vec<f32> {
        if burst.len() != 27 {
            return Vec::new();
        }
        self.decode_slots(burst)
    }

    /// One to four contiguous 20 ms AMBE+2 slots, including NXDN half-frames.
    pub fn decode_slots(&mut self, burst: &[u8]) -> Vec<f32> {
        if !matches!(burst.len(), 9 | 18 | 27 | 36) {
            return Vec::new();
        }
        let mut audio = Vec::with_capacity(burst.len() / 9 * 160);
        for bytes in burst.as_chunks::<9>().0 {
            let dibits: [u8; 36] = std::array::from_fn(|i| (bytes[i / 4] >> (6 - 2 * (i % 4))) & 3);
            let frame = decode_frame(&dibits);
            let mut pcm = [0.; 160];
            if !matches!(
                self.decoder.decode(Some(&frame), &mut pcm),
                FrameOutcome::Speech
            ) {
                self.concealed += 1;
            }
            audio.extend(pcm.map(|sample| (sample / 32768.).clamp(-1., 1.)));
        }
        audio
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_dmrgo_air_frames() {
        let mut decoder = DmrVocoder::new();
        assert!(decoder.decode(&[0; 26]).is_empty());
        assert!(decoder.decode_slots(&[0; 17]).is_empty());
        assert_eq!(DmrVocoder::new().decode_slots(&[0; 36]).len(), 640);
        for (hz, slot) in [
            (1000, [0x8a, 0xae, 0x8e, 0xe9, 0x46, 0xe4, 0x40, 0x04, 0x4e]),
            (1500, [0xb8, 0x8c, 0x8c, 0xeb, 0x70, 0xc4, 0x40, 0x04, 0x4a]),
        ] {
            let pcm = decoder.decode(&slot.repeat(3));
            assert_eq!(pcm.len(), 480);
            assert_eq!(decoder.concealed, 0);
            let amplitude = pcm.iter().copied().map(f32::abs).fold(0., f32::max);
            assert!(amplitude > 0.001 && amplitude < 1., "{amplitude}");
            let crossings = pcm.windows(2).filter(|s| s[0] <= 0. && s[1] > 0.).count();
            assert!(crossings.abs_diff(hz * 60 / 1000) <= 1, "{crossings}");
        }
    }
}
