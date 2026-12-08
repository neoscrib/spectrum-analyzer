//! GPS PRNs 1–32, IS-GPS-200N Table 3-Ia and §3.3.2.3.
pub const CHIPS: usize = 1023;
const TAPS: [(usize, usize); 32] = [
    (2, 6),
    (3, 7),
    (4, 8),
    (5, 9),
    (1, 9),
    (2, 10),
    (1, 8),
    (2, 9),
    (3, 10),
    (2, 3),
    (3, 4),
    (5, 6),
    (6, 7),
    (7, 8),
    (8, 9),
    (9, 10),
    (1, 4),
    (2, 5),
    (3, 6),
    (4, 7),
    (5, 8),
    (6, 9),
    (1, 3),
    (4, 6),
    (5, 7),
    (6, 8),
    (7, 9),
    (8, 10),
    (1, 6),
    (2, 7),
    (3, 8),
    (4, 9),
];
/// +1 denotes the binary zero chip; -1 denotes binary one.
pub fn code(prn: u8) -> [f32; CHIPS] {
    assert!((1..=32).contains(&prn));
    let (a, b) = TAPS[prn as usize - 1];
    let mut g1 = [1u8; 10];
    let mut g2 = [1u8; 10];
    let mut out = [0.; CHIPS];
    for chip in &mut out {
        *chip = if g1[9] ^ g2[a - 1] ^ g2[b - 1] == 0 {
            1.
        } else {
            -1.
        };
        let f1 = g1[2] ^ g1[9];
        let f2 = g2[1] ^ g2[2] ^ g2[5] ^ g2[7] ^ g2[8] ^ g2[9];
        g1.rotate_right(1);
        g1[0] = f1;
        g2.rotate_right(1);
        g2[0] = f2;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn icd_first_ten_chips() {
        // Independent published octal vectors, IS-GPS-200N Table 3-Ia.
        let octal = [
            0o1440, 0o1620, 0o1710, 0o1744, 0o1133, 0o1455, 0o1131, 0o1454, 0o1626, 0o1504, 0o1642,
            0o1750, 0o1764, 0o1772, 0o1775, 0o1776, 0o1156, 0o1467, 0o1633, 0o1715, 0o1746, 0o1763,
            0o1063, 0o1706, 0o1743, 0o1761, 0o1770, 0o1774, 0o1127, 0o1453, 0o1625, 0o1712,
        ];
        for prn in 1..=32 {
            let first = code(prn)[..10]
                .iter()
                .fold(0u16, |v, x| (v << 1) | u16::from(*x < 0.));
            assert_eq!(first, octal[prn as usize - 1], "PRN {prn}");
        }
    }
    #[test]
    fn gold_code_correlations_and_uniqueness() {
        let codes: Vec<_> = (1..=32).map(code).collect();
        for (a, x) in codes.iter().enumerate() {
            assert_eq!(x.len(), 1023);
            assert!(x.iter().sum::<f32>().abs() <= 65.);
            assert_eq!(x.iter().map(|v| v * v).sum::<f32>(), 1023.);
            for shift in 1..1023 {
                let sum: f32 = (0..1023).map(|i| x[i] * x[(i + shift) % 1023]).sum();
                assert!(sum.abs() <= 65., "autocorrelation {a}/{shift}: {sum}");
            }
            for y in &codes[a + 1..] {
                assert_ne!(x, y);
                for shift in [0, 1, 17, 333, 1022] {
                    assert!(
                        (0..1023)
                            .map(|i| x[i] * y[(i + shift) % 1023])
                            .sum::<f32>()
                            .abs()
                            <= 65.
                    );
                }
            }
        }
    }
    #[test]
    fn independent_delay_construction_and_repetition() {
        let delays = [
            5, 6, 7, 8, 17, 18, 139, 140, 141, 251, 252, 254, 255, 256, 257, 258, 469, 470, 471,
            472, 473, 474, 509, 512, 513, 514, 515, 516, 859, 860, 861, 862,
        ];
        let (mut a, mut b) = (1023u16, 1023u16);
        let mut g1 = Vec::new();
        let mut g2 = Vec::new();
        for _ in 0..2046 {
            g1.push((a >> 9) & 1);
            g2.push((b >> 9) & 1);
            let fa = ((a >> 2) ^ (a >> 9)) & 1;
            let fb = ((b >> 1) ^ (b >> 2) ^ (b >> 5) ^ (b >> 7) ^ (b >> 8) ^ (b >> 9)) & 1;
            a = ((a << 1) & 1023) | fa;
            b = ((b << 1) & 1023) | fb;
        }
        assert_eq!(&g1[..1023], &g1[1023..]);
        assert_eq!(&g2[..1023], &g2[1023..]);
        for prn in 1..=32 {
            let local = code(prn);
            for i in 0..2046 {
                let bit = g1[i] ^ g2[(i + 1023 - delays[prn as usize - 1]) % 1023];
                assert_eq!(local[i % 1023] < 0., bit != 0, "PRN {prn}, chip {i}");
            }
        }
    }
}
