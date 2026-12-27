//! Only validated broadcast pages survive a restart. Never restore bit
//! sync, tracking state, a timing anchor, receiver clock or position.
use super::{GpsReceiver, cnav, nav, pvt};
use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;

pub(super) type Updates = BTreeMap<u8, Option<Vec<String>>>;
const MAX_AGE: f64 = 7200.;

// A 300-bit page ends on a nibble boundary. Store exactly 75 hex digits,
// MSB first, with no byte padding and no loss of leading zeroes.
fn pack(bits: &str) -> String {
    bits.as_bytes()
        .as_chunks::<4>()
        .0
        .iter()
        .map(|chunk| {
            let n = chunk.iter().fold(0, |x, b| x << 1 | (b & 1) as usize);
            b"0123456789ABCDEF"[n] as char
        })
        .collect()
}
fn unpack(hex: &str) -> Option<[u8; 300]> {
    if hex.len() != 75 {
        return None;
    }
    let mut out = [0; 300];
    for (n, chunk) in hex.bytes().zip(out.as_chunks_mut::<4>().0) {
        let digit = (n as char).to_digit(16)? as u8;
        *chunk = std::array::from_fn(|i| digit >> (3 - i) & 1);
    }
    Some(out)
}
// Only publish newly received pages. A clock or delay update can
// supersede a saved CNAV message even with the same MT10 epoch.
pub(super) fn changed(
    navigation: &nav::Navigation,
    eph: &nav::Ephemeris,
    previous: Option<&nav::Ephemeris>,
) -> bool {
    if eph.cached {
        return false;
    }
    if eph.cnav.is_some() {
        return navigation
            .anchor
            .as_ref()
            .is_some_and(|f| matches!(f.id, 10 | 11 | 30..=37));
    }
    previous.is_none_or(|p| p.cached || p.sf1_tow != eph.sf1_tow || p.iodc != eph.iodc)
}

pub(super) fn encode(navigation: &nav::Navigation) -> Option<Vec<String>> {
    Some(
        navigation
            .broadcast_pages()?
            .iter()
            .map(|f| pack(&f.bits))
            .collect(),
    )
}

fn restore(prn: u8, pages: &[String], now: f64, week: i32, l2: bool) -> Option<nav::Ephemeris> {
    if pages.len() != 3 && !(l2 && pages.len() == 4) {
        return None;
    }
    let frames = pages
        .iter()
        .map(|page| {
            let bits = unpack(page)?;
            if l2 {
                let f = cnav::Cnav::parse(prn, &bits)?;
                let details = f.cnav.as_ref()?;
                (details.crc_valid && details.consistent && !f.alert).then_some(f)
            } else {
                nav::parse_cached(prn, &bits)
            }
        })
        .collect::<Option<Vec<_>>>()?;
    let first = &frames[0];
    let mut eph = if l2 {
        if first.id != 10
            || frames[1].id != 11
            || frames[2].id != 30
            || frames.get(3).is_some_and(|f| {
                !matches!(f.id, 31..=37) || pvt::wrapped(f.tow - frames[2].tow) <= 0.
            })
        {
            return None;
        }
        // The week refers to the start of MT10. Re-run the live orbit,
        // clock, health and correction checks without seeding symbol sync,
        // a timing anchor or the live ionosphere/UTC model.
        let wn = nav::week_era(
            cnav::get(first.bits.as_bytes(), 39, 13) as i32,
            Some(week),
            8192,
        );
        let mut decoder = cnav::Cnav::default();
        let mut orbit = None;
        for f in &frames {
            orbit = decoder.broadcast(f, Some(wn), &mut None);
        }
        orbit?
    } else {
        nav::ephemeris(first, &frames[1], &frames[2], Some(week))?
    };
    // Compare absolute times, including pages on either side of a GPS
    // week rollover. Allow a minute of tolerance for GPS vs UTC/skew.
    let age = now - (eph.week as f64 * 604800. + first.tow);
    let reference_limit = if l2 { 5400. } else { MAX_AGE };
    if eph.health != 0
        || frames
            .iter()
            .any(|f| !(-60. ..=MAX_AGE).contains(&(age - pvt::wrapped(f.tow - first.tow))))
        || [eph.toe, eph.toc]
            .iter()
            .any(|t| (age - pvt::wrapped(t - first.tow)).abs() > reference_limit)
    {
        return None;
    }
    eph.cached = true;
    Some(eph)
}

#[wasm_bindgen]
impl GpsReceiver {
    /// Called only at live receiver startup, including an empty cold start.
    /// Only the selected signal can supply orbits. The other signal can
    /// prioritize a PRN for acquisition after the same validity checks.
    pub fn restore_ephemerides(
        &mut self,
        json: &str,
        unix_ms: f64,
        other_band: Option<String>,
    ) -> usize {
        if self.started || !unix_ms.is_finite() || json.len() > 65536 {
            return 0;
        }
        let Some(week) = self.config.approximate_week else {
            return 0;
        };
        let now = unix_ms / 1000. - 315964800.;
        let entries = serde_json::from_str::<serde_json::Value>(json).unwrap_or_default();
        let other = other_band
            .filter(|s| s.len() <= 65536)
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .unwrap_or_default();
        let decode = |prn, value: &serde_json::Value, l2| {
            let pages = <Vec<String> as serde::Deserialize>::deserialize(value).ok()?;
            restore(prn, &pages, now, week, l2)
        };
        let l2 = self.config.l2();
        let mut hints = Vec::new();
        self.ephemerides.clear();
        let updates = self.cache_updates.insert(Updates::new());
        for &prn in &self.config.prns {
            let key = prn.to_string();
            if let Some(value) = entries.get(&key) {
                if let Some(eph) = decode(prn, value, l2) {
                    self.ephemerides.insert(prn, eph);
                    continue;
                }
                updates.insert(prn, None);
            }
            // Only PRNs 1–32 are common to our two GPS search ranges.
            if prn <= 32 && other.get(&key).and_then(|v| decode(prn, v, !l2)).is_some() {
                hints.push(prn);
            }
        }
        // Stable within each tier. The worker and fallback both consume
        // this rotation and still independently verify every candidate.
        self.config.prns.sort_by_key(|p| {
            if self.ephemerides.contains_key(p) {
                0
            } else if hints.contains(p) {
                1
            } else {
                2
            }
        });
        self.startup_priority_count = self.ephemerides.len() + hints.len();
        self.ephemerides.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gps::Config;

    fn encode(words: [u32; 10]) -> String {
        let mut previous = 0;
        let mut out = String::new();
        for word in words {
            let data = word ^ if previous & 1 != 0 { 0xffffff } else { 0 };
            let tx = data << 6 | nav::parity(word, previous) as u32;
            previous = (tx & 3) as u8;
            out.push_str(&format!("{tx:030b}"));
        }
        out
    }

    // Three parity-valid LNAV subframes at the end of GPS week 2200,
    // with toe and toc at midnight in the following week.
    fn frames(health: u32, issue: u32) -> [String; 3] {
        std::array::from_fn(|i| {
            let mut words = [0; 10];
            words[0] = 0x8b0000;
            words[1] = (100796 + i as u32) << 7 | ((i as u32 + 1) << 2);
            match i {
                0 => words[2] = ((2200 % 1024) << 14) | (health << 2),
                1 => {
                    words[2] = issue << 16;
                    words[7] = (5153 << 19) >> 24;
                    words[8] = (5153 << 19) & 0xffffff;
                }
                _ => {}
            }
            pack(&encode(words))
        })
    }
    #[test]
    fn checks_absolute_week_age_health_issues_and_parity() {
        let now = 2201. * 604800. + 10.;
        let mut good = frames(0, 0);
        assert!(restore(8, &good, now, 2201, false).is_some());
        for offset in [-300., 7201., 604800.] {
            assert!(restore(8, &good, now + offset, 2201, false).is_none());
        }
        assert!(restore(8, &frames(1, 0), now, 2201, false).is_none());
        assert!(restore(8, &frames(0, 1), now, 2201, false).is_none());
        let flip = if &good[2][50..51] == "1" { "0" } else { "1" };
        good[2].replace_range(50..51, flip);
        assert!(restore(8, &good, now, 2201, false).is_none());
    }

    #[test]
    fn only_prioritizes_selected_prns_and_never_seeds_timing_or_a_fix() {
        let config = Config {
            prns: vec![2, 8, 4],
            approximate_week: Some(2201),
            ..Config::default()
        };
        let mut receiver = GpsReceiver::build(config, 2400000., 0., 0).unwrap();
        let frames = frames(0, 0);
        let json = serde_json::json!({"8": frames, "9": frames}).to_string();
        let now = (315964800. + 2201. * 604800. + 10.) * 1000.;
        assert_eq!(receiver.restore_ephemerides(&json, now, None), 1);
        assert_eq!(receiver.config.prns, [8, 2, 4]);
        assert!(receiver.ephemerides[&8].cached);
        assert!(receiver.history.is_empty() && receiver.channels.is_empty());
        receiver.update_position();
        assert!(receiver.clock_epoch.is_none() && receiver.fix.is_none());
    }
}
