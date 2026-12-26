//! GOES-R HRIT channel coding. Symbols are soft BPSK decisions, positive = 1.
//! The first six convolutional input bits of the attached sync marker (ASM)
//! still depend on the previous frame. Correlate only the remaining 52 symbols.
const FRAME: usize = 1024 * 16;
const DATA: usize = FRAME - 64;
const TAIL: usize = 64;
const ASM: u64 = 0x03b10b02f33d2076;
const MASK: u64 = (1 << 52) - 1;

fn pn_sequence() -> [u8; 255] {
    let mut lfsr = 255u8;
    std::array::from_fn(|_| {
        let mut byte = 0;
        for _ in 0..8 {
            byte = byte << 1 | (lfsr & 1);
            let next = (lfsr ^ (lfsr >> 3) ^ (lfsr >> 5) ^ (lfsr >> 7)) & 1;
            lfsr = (lfsr >> 1) | next << 7;
        }
        byte
    })
}

const fn pair(r: usize) -> usize {
    (((r & 0x4f).count_ones() & 1) * 2 + ((r & 0x6d).count_ones() & 1)) as usize
}
const BRANCH: [usize; 32] = {
    let mut table = [0; 32];
    let mut i = 0;
    while i < 32 {
        table[i] = pair(2 * i);
        i += 1;
    }
    table
};

pub struct Framer {
    pending: Vec<i8>,
    paths: Vec<u64>,
    pn: [u8; 255],
    pub good: u32,
    pub bad: u32,
    pub corrected: u32,
    pub flips: u32,
    pub locked: bool,
}
impl Framer {
    pub fn new() -> Self {
        Self {
            pending: Vec::with_capacity(FRAME * 5),
            paths: vec![0; (DATA + TAIL) / 2],
            pn: pn_sequence(),
            good: 0,
            bad: 0,
            corrected: 0,
            flips: 0,
            locked: false,
        }
    }
    pub fn push(&mut self, symbol: i8) {
        self.pending.push(symbol);
    }

    // Correlate both polarities. Rank by reliability-weighted correlation to
    // pick the real marker even when a noisy frame has other partial matches.
    fn sync(&self, count: usize) -> Option<(usize, bool)> {
        let mut bits = 0u64;
        let mut best = None;
        let mut score = 0;
        for (pos, &s) in self.pending[..count + 63].iter().enumerate() {
            bits = bits << 1 | (s > 0) as u64;
            if pos < 63 {
                continue;
            }
            let errors = ((bits ^ ASM) & MASK).count_ones();
            if errors.min(52 - errors) > 11 {
                continue;
            }
            let mut sum = 0i32;
            for j in 0..52 {
                let value = self.pending[pos - j] as i32;
                sum += if ASM >> j & 1 == 1 { value } else { -value };
            }
            if sum.abs() > score {
                score = sum.abs();
                best = Some((pos - 63, sum < 0));
            }
        }
        best
    }
    pub fn take(&mut self, finish: bool) -> Vec<u8> {
        let mut out = Vec::new();
        // Keep the next ASM for traceback, except at an exact end of recording.
        let needed = FRAME + if finish { 0 } else { TAIL };
        while self.pending.len() >= needed {
            let starts = (self.pending.len() + 1 - needed).min(FRAME);
            let (start, inverted) = if self.locked {
                // Continue through a damaged sync word at the predicted phase.
                (0, self.sync(1).is_some_and(|v| v.1))
            } else if let Some(found) = self.sync(starts) {
                found
            } else {
                self.pending.drain(..starts);
                continue;
            };
            let end = start + ((FRAME + TAIL).min(self.pending.len() - start) & !1);
            // Inverting both outputs is equivalent to complementing all state
            // bits. Differential decoding removes this ambiguity automatically.
            let mut block = [0; 1020];
            let flips = viterbi(
                &self.pending[start + 64..end],
                inverted,
                &mut self.paths,
                &mut block,
            );
            for (i, b) in block.iter_mut().enumerate() {
                *b ^= self.pn[i % 255];
            }
            let mut vcdu = [0u8; 892];
            let mut fixes = 0;
            let ok = (0..4).all(|lane| {
                let word: [u8; 255] = std::array::from_fn(|j| block[4 * j + lane]);
                let result = rs2::correct_message(&word);
                let Some(message) = result.message else {
                    return false;
                };
                if let rs2::RSState::Corrected(n) = result.state {
                    fixes += n as u32;
                }
                for j in 0..223 {
                    vcdu[j * 4 + lane] = message[j];
                }
                true
            });
            if ok && vcdu[0] >> 6 == 1 {
                self.good += 1;
                self.corrected += fixes;
                self.flips = flips;
                self.locked = true;
                out.extend_from_slice(&vcdu);
                self.pending.drain(..start + FRAME);
            } else {
                self.bad += 1;
                // A lost symbol can shift the next sync into the end of this
                // frame. Keep a margin and re-search instead of assuming phase.
                self.pending
                    .drain(..if self.locked { FRAME - 128 } else { starts });
                self.locked = false;
            }
        }
        out
    }
}

// Rate 1/2, K=7, continuous encoder. After NRZ-M encoding 0x1acffc1d,
// the known encoder state is 41 (or its complement). A branch and its
// complement share one signed metric. Store a single survivor bit per state.
fn viterbi(soft: &[i8], inverted: bool, paths: &mut [u64], data: &mut [u8; 1020]) -> u32 {
    let mut score = [-100_000_000i32; 64];
    score[if inverted { 41 ^ 63 } else { 41 }] = 0;
    for (symbols, survivor) in soft.chunks_exact(2).zip(paths.iter_mut()) {
        let a = symbols[0] as i32;
        let b = symbols[1] as i32;
        let metrics = [-a - b, -a + b, a - b, a + b];
        let mut row = 0u64;
        let mut next = [0; 64];
        for i in 0..32 {
            let m = metrics[BRANCH[i]];
            let (l, h) = (score[i], score[i + 32]);
            next[2 * i] = (l + m).max(h - m);
            next[2 * i + 1] = (l - m).max(h + m);
            let decisions = ((h - m > l + m) as u64) | (((h + m > l - m) as u64) << 1);
            row |= decisions << (i * 2);
        }
        *survivor = row;
        score = next;
    }
    let mut state = (0..64).max_by_key(|&i| score[i]).unwrap();
    let mut errors = 0;
    for i in (0..soft.len() / 2).rev() {
        let reg = state | (((paths[i] >> state) & 1) as usize) << 6;
        if i < DATA / 2 {
            let bit = (reg ^ (reg >> 1)) & 1; // NRZ-M
            data[i / 8] |= (bit as u8) << (7 - i % 8);
            let hard = (soft[2 * i] > 0) as usize * 2 + (soft[2 * i + 1] > 0) as usize;
            errors += (pair(reg) ^ hard).count_ones();
        }
        state = reg >> 1;
    }
    errors
}
