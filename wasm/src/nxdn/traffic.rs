//! RTCH/RDCH traffic. Only an integrity-checked VCALL can open the audio gate.
use super::coding::{control, number, whitening};
use serde::Serialize;

#[derive(Clone, Copy, PartialEq, Serialize, Debug)]
pub struct Header {
    source: u16,
    target: u16,
    group: bool,
    private: bool,
    unsupported: bool,
    emergency: bool,
}

impl Header {
    fn parse(bits: &[u8]) -> Self {
        let kind = number(&bits[16..19]);
        Self {
            source: number(&bits[24..40]),
            target: number(&bits[40..56]),
            group: kind <= 1,
            private: number(&bits[56..58]) != 0,
            // Only the 4800 bit/s enhanced half-rate vocoder is supported.
            unsupported: !matches!(kind, 0 | 1 | 4) || number(&bits[21..24]) != 0,
            emergency: bits[8] != 0,
        }
    }
}

#[derive(Default, Serialize)]
pub struct Frame {
    at: u64,
    pub ran: u8,
    pub header: Option<Header>,
    pub serial: u32,
    pub voice: Vec<u8>,
    pub offset: u16,
    pub facch: u8,
    pub errors: u8,
    pub release: bool,
}

#[derive(Default)]
pub struct Traffic {
    header: Option<Header>,
    ran: u8,
    last: Option<u64>,
    serial: u32,
    next: Option<u16>,
    fragments: [[u8; 18]; 4],
}

impl Traffic {
    fn close(&mut self) {
        self.header = None;
        self.next = None;
    }

    fn signal(&mut self, bits: &[u8], frame: &mut Frame) {
        match number(&bits[2..8]) {
            1 => {
                let header = Header::parse(bits);
                if self.header != Some(header) {
                    self.serial = self.serial.wrapping_add(1);
                }
                self.header = Some(header);
            }
            // VCALL_IV, TX_REL_EX, TX_REL, idle and disconnect.
            3 | 7 | 8 | 16 | 17 => {
                self.close();
                frame.release = true;
            }
            _ => {}
        }
    }

    fn fragment(&mut self, bits: &[u8], frame: &mut Frame) {
        let part = 3 - number(&bits[..2]);
        if part != 0 && self.next != Some(part) {
            self.next = None;
            return;
        }
        self.fragments[part as usize].copy_from_slice(&bits[8..26]);
        self.next = Some(part + 1);
        if part == 3 {
            let message = self.fragments;
            self.next = None;
            self.signal(message.as_flattened(), frame);
        }
    }

    pub fn decode(&mut self, at: u64, symbols: &[f32; 182]) -> Option<Frame> {
        let pn = whitening();
        let mut soft = [[0.; 2]; 182];
        for (i, &value) in symbols.iter().enumerate() {
            let signed = if pn[i] == 1 { -value } else { value };
            soft[i] = [(-signed).clamp(-1., 1.), (signed.abs() - 2.).clamp(-1., 1.)];
        }
        let lich = soft[..8]
            .iter()
            .fold(0u8, |v, s| (v << 1) | (s[0] > 0.) as u8);
        // LICH duplicates each sign with a fixed magnitude bit. Check high-nibble parity.
        if ((lich >> 4).count_ones() as u8 & 1) != (lich & 1)
            || soft[..8].iter().filter(|s| s[1] < 0.).count() > 1
            || lich >> 6 == 0
            || !matches!((lich >> 4) & 3, 0 | 2)
        {
            return None;
        }
        let sacch = control::<36>(&soft[8..38], 12, (6, 5), (6, 0x27))?;
        let ran = number(&sacch[2..8]) as u8;
        if self.ran != ran || self.last.is_none_or(|prev| at.abs_diff(prev + 3840) > 80) {
            self.close();
        }
        self.last = Some(at);
        self.ran = ran;
        let mut frame = Frame {
            at,
            ran,
            ..Frame::default()
        };
        if lich & 32 != 0 {
            self.fragment(&sacch, &mut frame);
        } else {
            self.next = None;
        }
        let mode = (lich >> 2) & 3;
        // A stolen half carries control instead of two 20 ms speech slots.
        for half in 0..2 {
            if mode & (2 >> half) != 0 {
                continue;
            }
            let start = 38 + 72 * half;
            if let Some(bits) = control::<96>(&soft[start..start + 72], 16, (4, 1), (12, 0x80f)) {
                frame.facch += 1;
                self.signal(&bits, &mut frame);
            } else {
                frame.errors += 1;
            }
        }
        if frame.release || frame.errors > 0 && frame.facch == 0 {
            self.close();
        }
        frame.header = self.header;
        frame.serial = self.serial;
        if self.header.is_some_and(|h| !h.private && !h.unsupported) && frame.errors == 0 {
            for half in 0..2 {
                if mode & (2 >> half) == 0 {
                    continue;
                }
                if frame.voice.is_empty() {
                    frame.offset = half as u16 * 1920;
                }
                let start = 38 + 72 * half;
                for group in soft[start..start + 72].chunks_exact(4) {
                    frame.voice.push(group.iter().fold(0, |v, s| {
                        (v << 2) | ((s[0] > 0.) as u8) << 1 | (s[1] > 0.) as u8
                    }));
                }
            }
        }
        Some(frame)
    }
}
