//! NXDN TS 1-A, sections 4.5–4.6. Punctures carry zero confidence.
//! All bits on the wire are MSB first, including the CRC.
pub const SYNC: [f32; 10] = [-3., 1., -3., 3., -3., -3., 3., 3., -1., 3.];

pub fn whitening() -> [u8; 182] {
    let mut state = 0xe4u16;
    std::array::from_fn(|_| {
        let bit = state & 1;
        state = (state >> 1) | (((state ^ (state >> 4)) & 1) << 8);
        bit as u8
    })
}

pub fn checksum(bits: &[u8], width: usize, polynomial: u32) -> u32 {
    let mask = (1 << width) - 1;
    let mut register = mask;
    for &bit in bits {
        let feedback = (register >> (width - 1)) ^ bit as u32;
        register = ((register << 1) ^ (feedback * polynomial)) & mask;
    }
    register
}

pub fn parity(state: usize, mask: usize) -> u8 {
    ((state & mask).count_ones() & 1) as u8
}

// Maximum-likelihood terminated K=5, rate 1/2 convolutional code.
// ACS uses one 16-bit predecessor mask per trellis step.
fn viterbi<const N: usize>(pairs: &[[f32; 2]; N]) -> [u8; N] {
    let mut prev = [f32::NEG_INFINITY; 16];
    prev[0] = 0.;
    let mut path = [0u16; N];
    for (t, &[a, b]) in pairs.iter().enumerate() {
        let mut next = [0.; 16];
        for (s, metric) in next.iter_mut().enumerate() {
            let cost =
                (if parity(s, 25) == 1 { a } else { -a }) + if parity(s, 23) == 1 { b } else { -b };
            let lo = prev[s >> 1] + cost;
            let hi = prev[8 + (s >> 1)] - cost;
            if hi > lo {
                path[t] |= 1 << s;
            }
            *metric = lo.max(hi);
        }
        prev = next;
    }
    let mut state = 0;
    let mut bits = [0; N];
    for t in (0..N).rev() {
        bits[t] = (state & 1) as u8;
        state = (state >> 1) | ((((path[t] >> state) & 1) as usize) << 3);
    }
    bits
}

pub fn control<const N: usize>(
    soft: &[[f32; 2]],
    rows: usize,
    puncture: (usize, usize),
    crc: (usize, u32),
) -> Option<[u8; N]> {
    let mut pairs = [[0.; 2]; N];
    let cols = soft.len() * 2 / rows;
    let mut index = 0;
    for (i, sample) in pairs.iter_mut().flatten().enumerate() {
        if i % puncture.0 == puncture.1 {
            continue;
        }
        let pos = (index % rows) * cols + index / rows;
        *sample = soft[pos / 2][pos % 2];
        index += 1;
    }
    let bits = viterbi(&pairs);
    (checksum(&bits[..N - 4], crc.0, crc.1) == 0).then_some(bits)
}

pub fn number(bits: &[u8]) -> u16 {
    bits.iter().fold(0, |v, b| (v << 1) | *b as u16)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sync_and_whitening() {
        assert_eq!(
            SYNC.iter().fold(0u32, |bits, &x| (bits << 2)
                | ((x < 0.) as u32) * 2
                | ((x.abs() > 2.) as u32)),
            0xcdf59
        );
        assert_eq!(number(&whitening()[..8]), 0x27);
    }
}
