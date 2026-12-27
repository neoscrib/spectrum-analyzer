//! Optional independent sample, doi:10.5281/zenodo.1184601.
//! Extract the 3 MSPS signed IQ file as described in docs/gps.md.
use super::*;

#[test]
fn published_l2_recording() {
    use std::io::Read;
    let Ok(path) = std::env::var("GPS_L2_CAPTURE") else {
        return;
    };
    let config = Config {
        signal: Signal::L2c,
        prns: vec![7, 8, 10, 15, 19, 21, 24, 26, 27, 28],
        coherent_ms: 20,
        noncoherent: 1,
        doppler_step_hz: 25.,
        doppler_max_hz: 3500.,
        ..Default::default()
    };
    let mut rx = GpsReceiver::build(config, 3_000_000., 0., 0).unwrap();
    let mut f = std::fs::File::open(path).unwrap();
    let mut block = [0u8; 131072];
    let mut types = std::collections::BTreeSet::new();
    let mut boundary = 0;
    while f.read_exact(&mut block).is_ok() {
        // signed bytes to unsigned, preserving the exact codes
        for b in &mut block {
            *b ^= 128;
        }
        rx.ingest(&block, rx.samples).unwrap();
        for _ in 0..4 {
            rx.acquire(16);
        }
        if rx.samples >= boundary {
            rx.update_position();
            types.extend(rx.history.iter().map(|f| f.id));
            boundary += 3_000_000;
        }
    }
    let pages: u32 = rx.channels.iter().map(|c| c.nav.valid).sum();
    eprintln!(
        "{} samples, {} valid messages, types {types:?}",
        rx.samples, pages
    );
    assert!(rx.samples >= 630_000_000);
    assert_eq!(rx.losses, 0);
    assert_eq!(rx.channels.len(), 10);
    assert!(
        rx.channels
            .iter()
            .all(|c| c.good_ms >= 500 && c.status().cl_epoch.is_some() && c.nav.valid >= 15)
    );
    assert!(
        rx.history
            .iter()
            .all(|f| f.cnav.as_ref().is_some_and(|c| c.crc_valid && c.consistent))
    );
    assert!([10, 11, 33].into_iter().all(|id| types.contains(&id)));
    // A valid CRC does not make these synthetic orbit times usable.
    let first = rx.history.iter().find(|f| f.id == 10).unwrap();
    assert_eq!(cnav::get(first.bits.as_bytes(), 71, 11) * 300, 7200);
    assert!(first.tow < 240.);
    assert!(rx.fix.is_none());
}
