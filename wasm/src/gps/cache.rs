//! Only the three broadcast subframes survive a restart. Never restore bit
//! sync, tracking state, a timing anchor, receiver clock or position.
use super::{GpsReceiver, nav, pvt};
use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;

pub(super) type Updates = BTreeMap<u8, Option<[String; 3]>>;
const MAX_AGE: f64 = 7200.;

fn restore(prn: u8, bits: &[String; 3], now: f64, week: i32) -> Option<nav::Ephemeris> {
    let a = nav::parse_cached(prn, &bits[0])?;
    let b = nav::parse_cached(prn, &bits[1])?;
    let c = nav::parse_cached(prn, &bits[2])?;
    let mut eph = nav::ephemeris(&a, &b, &c, Some(week))?;
    // Compare absolute time, not just time-of-week. SF2/3 and toe/toc
    // may fall across a week boundary from SF1. The host clock is only
    // a freshness check, with a minute of tolerance for GPS vs UTC/skew.
    let age = now - (eph.week as f64 * 604800. + a.tow);
    if eph.health != 0
        || [a.tow, b.tow, c.tow]
            .iter()
            .any(|t| !(-60. ..=MAX_AGE).contains(&(age - pvt::wrapped(t - a.tow))))
        || [eph.toe, eph.toc]
            .iter()
            .any(|t| (age - pvt::wrapped(t - a.tow)).abs() > MAX_AGE)
    {
        return None;
    }
    eph.cached = true;
    Some(eph)
}

#[wasm_bindgen]
impl GpsReceiver {
    /// Called only at live receiver startup, including an empty cold start.
    pub fn restore_ephemerides(&mut self, json: &str, unix_ms: f64) -> usize {
        if self.started || !unix_ms.is_finite() || json.len() > 65536 {
            return 0;
        }
        let Some(week) = self.config.approximate_week else {
            return 0;
        };
        let now = unix_ms / 1000. - 315964800.;
        let entries = serde_json::from_str::<serde_json::Value>(json).unwrap_or_default();
        let updates = self.cache_updates.get_or_insert_with(Updates::new);
        for &prn in &self.config.prns {
            let Some(value) = entries.get(prn.to_string()) else {
                continue;
            };
            let eph = <[String; 3] as serde::Deserialize>::deserialize(value)
                .ok()
                .and_then(|bits| restore(prn, &bits, now, week));
            if let Some(eph) = eph {
                self.ephemerides.insert(prn, eph);
            } else {
                updates.insert(prn, None);
            }
        }
        // Prefer previously heard satellites without expanding the PRN mask
        // or skipping normal acquisition and independent peak verification.
        self.config
            .prns
            .sort_by_key(|p| !self.ephemerides.contains_key(p));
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
            encode(words)
        })
    }
    #[test]
    fn checks_absolute_week_age_health_issues_and_parity() {
        let now = 2201. * 604800. + 10.;
        let mut good = frames(0, 0);
        assert!(restore(8, &good, now, 2201).is_some());
        for offset in [-300., 7201., 604800.] {
            assert!(restore(8, &good, now + offset, 2201).is_none());
        }
        assert!(restore(8, &frames(1, 0), now, 2201).is_none());
        assert!(restore(8, &frames(0, 1), now, 2201).is_none());
        let flip = if &good[2][50..51] == "1" { "0" } else { "1" };
        good[2].replace_range(50..51, flip);
        assert!(restore(8, &good, now, 2201).is_none());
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
        assert_eq!(receiver.restore_ephemerides(&json, now), 1);
        assert_eq!(receiver.config.prns, [8, 2, 4]);
        assert!(receiver.ephemerides[&8].cached);
        assert!(receiver.history.is_empty() && receiver.channels.is_empty());
        receiver.update_position();
        assert!(receiver.clock_epoch.is_none() && receiver.fix.is_none());
    }
}
