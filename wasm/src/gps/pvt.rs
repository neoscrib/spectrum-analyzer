//! Broadcast-orbit standalone positioning, IS-GPS-200N Tables 20-II–20-IV.
use super::nav::{Ephemeris, IonoUtc};
use serde::Serialize;
use std::f64::consts::PI;
pub const C: f64 = 299_792_458.;
const MU: f64 = 3.986005e14;
const EARTH_RATE: f64 = 7.2921151467e-5;
pub fn wrapped(seconds: f64) -> f64 {
    (seconds + 302400.).rem_euclid(604800.) - 302400.
}
pub fn norm(x: [f64; 3]) -> f64 {
    x.iter().map(|v| v * v).sum::<f64>().sqrt()
}
fn subtract(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| a[i] - b[i])
}
/// ECEF at GPS transmit time and signal-specific code clock correction in seconds.
pub fn satellite(e: &Ephemeris, tow: f64) -> ([f64; 3], f64) {
    let dt = wrapped(tow - e.toe);
    let a = e.sqrt_a * e.sqrt_a;
    let mut motion = (MU / (a * a * a)).sqrt() + e.delta_n;
    let mut axis = a;
    if let Some(c) = &e.cnav {
        motion += 0.5 * c.delta_n_dot * dt;
        axis += c.a_dot * dt;
    }
    let m = e.m0 + motion * dt;
    let mut eccentric = m;
    for _ in 0..15 {
        let step = (eccentric - e.e * eccentric.sin() - m) / (1. - e.e * eccentric.cos());
        eccentric -= step;
        if step.abs() < 1e-13 {
            break;
        }
    }
    let anomaly = ((1. - e.e * e.e).sqrt() * eccentric.sin()).atan2(eccentric.cos() - e.e);
    let phi = anomaly + e.argument;
    let (sin2, cos2) = (2. * phi).sin_cos();
    let u = phi + e.cus * sin2 + e.cuc * cos2;
    let r = axis * (1. - e.e * eccentric.cos()) + e.crs * sin2 + e.crc * cos2;
    let inclination = e.inclination + e.inclination_dot * dt + e.cis * sin2 + e.cic * cos2;
    let node = e.omega0 + (e.omega_dot - EARTH_RATE) * dt - EARTH_RATE * e.toe;
    let (x, y) = (r * u.cos(), r * u.sin());
    let pos = [
        x * node.cos() - y * inclination.cos() * node.sin(),
        x * node.sin() + y * inclination.cos() * node.cos(),
        y * inclination.sin(),
    ];
    let tc = wrapped(tow - e.toc);
    let clock = e.af0 + e.af1 * tc + e.af2 * tc * tc
        - 4.442807633e-10 * e.e * e.sqrt_a * eccentric.sin()
        - e.tgd
        + e.cnav.as_ref().map_or(0., |c| c.isc_l2c);
    (pos, clock)
}
pub fn rotate(pos: [f64; 3], travel: f64) -> [f64; 3] {
    let (s, c) = (EARTH_RATE * travel).sin_cos();
    [c * pos[0] + s * pos[1], -s * pos[0] + c * pos[1], pos[2]]
}
/// Latitude/longitude in radians, ellipsoidal WGS84 height in metres.
pub fn geodetic(pos: [f64; 3]) -> [f64; 3] {
    let a = 6378137.;
    let eccentricity = 6.6943799901413165e-3;
    if norm(pos) < 1. {
        return [0., 0., -a];
    }
    let p = pos[0].hypot(pos[1]);
    let lon = pos[1].atan2(pos[0]);
    let mut lat = pos[2].atan2(p * (1. - eccentricity));
    let mut height = 0.;
    for _ in 0..12 {
        let n = a / (1. - eccentricity * lat.sin().powi(2)).sqrt();
        height = if lat.cos().abs() > 1e-8 {
            p / lat.cos() - n
        } else {
            pos[2].abs() - (1. - eccentricity) * n
        };
        let next = pos[2].atan2(p * (1. - eccentricity * n / (n + height)));
        if (next - lat).abs() < 1e-13 {
            break;
        }
        lat = next;
    }
    [lat, lon, height]
}
pub fn azel(receiver: [f64; 3], satellite: [f64; 3]) -> (f64, f64) {
    let geo = geodetic(receiver);
    let v = subtract(satellite, receiver);
    let length = norm(v);
    let (s, c) = geo[0].sin_cos();
    let (sl, cl) = geo[1].sin_cos();
    let east = -sl * v[0] + cl * v[1];
    let north = -s * cl * v[0] - s * sl * v[1] + c * v[2];
    let up = c * cl * v[0] + c * sl * v[1] + s * v[2];
    (
        east.atan2(north).rem_euclid(2. * PI),
        (up / length).clamp(-1., 1.).asin(),
    )
}
fn ionosphere(model: &IonoUtc, geo: [f64; 3], az: f64, el: f64, tow: f64) -> f64 {
    let elevation = el / PI;
    let psi = 0.0137 / (elevation + 0.11) - 0.022;
    let lat = (geo[0] / PI + psi * az.cos()).clamp(-0.416, 0.416);
    let lon = geo[1] / PI + psi * az.sin() / (lat * PI).cos();
    let magnetic = lat + 0.064 * ((lon - 1.617) * PI).cos();
    let time = (43200. * lon + tow).rem_euclid(86400.);
    let amplitude = (0..4)
        .map(|i| model.alpha[i] * magnetic.powi(i as i32))
        .sum::<f64>()
        .max(0.);
    let period = (0..4)
        .map(|i| model.beta[i] * magnetic.powi(i as i32))
        .sum::<f64>()
        .max(72000.);
    let x = 2. * PI * (time - 50400.) / period;
    let delay = 5e-9
        + if x.abs() < 1.57 {
            amplitude * (1. - x * x / 2. + x.powi(4) / 24.)
        } else {
            0.
        };
    C * (1. + 16. * (0.53 - elevation).powi(3)) * delay
}
fn troposphere(geo: [f64; 3], elevation: f64) -> f64 {
    if geo[2] > 10000. {
        return 0.;
    }
    let h = geo[2].clamp(-100., 10000.);
    let pressure = 1013.25 * (1. - 2.2557e-5 * h).powf(5.2568);
    let temperature = 288.15 - 0.0065 * h;
    let vapor = 6.108 * 0.5 * ((17.15 * temperature - 4684.) / (temperature - 38.45)).exp();
    0.002277 * (pressure + (1255. / temperature + 0.05) * vapor)
        / elevation.max(5f64.to_radians()).sin()
}
#[derive(Clone)]
pub struct Observation {
    pub prn: u8,
    pub transmit_tow: f64,
    pub week: Option<i32>,
    pub cn0: f64,
    pub ephemeris: Ephemeris,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsedSatellite {
    pub prn: u8,
    pub pseudorange_m: f64,
    pub transmit_tow: f64,
    pub satellite_clock_s: f64,
    pub azimuth_deg: f64,
    pub elevation_deg: f64,
    pub residual_m: f64,
    pub sigma_m: f64,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fix {
    pub sample: u64,
    pub gps_week: i32,
    pub week_era_resolved: bool,
    pub gps_tow: f64,
    pub latitude: f64,
    pub longitude: f64,
    pub altitude_m: f64,
    pub ecef: [f64; 3],
    pub clock_bias_s: f64,
    pub clock_reference_tow: f64,
    pub gdop: f64,
    pub pdop: f64,
    pub hdop: f64,
    pub residual_rms_m: f64,
    pub horizontal_sigma_m: f64,
    pub satellites: Vec<UsedSatellite>,
    pub ionosphere_corrected: bool,
    pub troposphere_corrected: bool,
    pub utc_unix_seconds: Option<f64>,
}
fn inverse(matrix: [[f64; 4]; 4]) -> Option<[[f64; 4]; 4]> {
    let mut a = [[0.; 8]; 4];
    for r in 0..4 {
        for c in 0..4 {
            a[r][c] = matrix[r][c];
        }
        a[r][r + 4] = 1.;
    }
    for col in 0..4 {
        let pivot =
            (col..4).max_by(|aidx, bidx| a[*aidx][col].abs().total_cmp(&a[*bidx][col].abs()))?;
        if a[pivot][col].abs() < 1e-14 {
            return None;
        }
        a.swap(col, pivot);
        let scale = a[col][col];
        for v in &mut a[col] {
            *v /= scale;
        }
        for r in 0..4 {
            if r != col {
                let f = a[r][col];
                for j in 0..8 {
                    a[r][j] -= f * a[col][j];
                }
            }
        }
    }
    Some(std::array::from_fn(|r| {
        std::array::from_fn(|c| a[r][c + 4])
    }))
}
fn utc(week: i32, tow: f64, model: &IonoUtc) -> Option<f64> {
    if !model.utc_valid || (week - model.week).abs() > 2 {
        return None;
    }
    let event = (model.leap_week - week) as f64 * 604800. + model.leap_day as f64 * 86400.;
    if model.leap_future != model.leap_seconds && (tow - event).abs() < 120. {
        return None;
    }
    let leap = if tow > event {
        model.leap_future
    } else {
        model.leap_seconds
    };
    Some(
        315964800. + week as f64 * 604800. + tow
            - leap as f64
            - model.a0
            - model.a1 * ((week - model.week) as f64 * 604800. + tow - model.tot)
            - model.a2 * ((week - model.week) as f64 * 604800. + tow - model.tot).powi(2),
    )
}
fn week_agrees(
    week: i32,
    tow: f64,
    reference_week: i32,
    reference_tow: f64,
    era_resolved: bool,
) -> bool {
    let expected =
        reference_week + ((reference_tow + wrapped(tow - reference_tow)) / 604800.).floor() as i32;
    if era_resolved {
        week == expected
    } else {
        (week - expected).rem_euclid(1024) == 0
    }
}
/// Code epochs plus parity-validated HOW resolve whole-millisecond ambiguity.
/// An arbitrary common receive-time origin adds the same clock bias to every
/// range; least squares solves that bias, not a browser-provided position.
pub fn solve(
    observations: &[Observation],
    sample: u64,
    iono: Option<&IonoUtc>,
    receive_reference: Option<f64>,
) -> Result<Fix, String> {
    let utc_model = iono;
    let iono = iono.filter(|m| m.iono_valid);
    if observations.len() < 4 {
        return Err(format!(
            "{} satellites have tracking, transmit time and complete healthy ephemeris; need at least 4.",
            observations.len()
        ));
    }
    let anchor = observations
        .iter()
        .find(|o| o.week.is_some())
        .unwrap_or(&observations[0]);
    let reference = anchor.transmit_tow;
    let reference_week = anchor.week.unwrap_or(anchor.ephemeris.week);
    if observations.iter().any(|o| {
        o.week.is_some_and(|week| {
            !week_agrees(
                week,
                o.transmit_tow,
                reference_week,
                reference,
                anchor.ephemeris.week_era_resolved && o.ephemeris.week_era_resolved,
            )
        })
    }) {
        return Err("Decoded GPS weeks disagree between satellites.".into());
    }
    let latest = observations
        .iter()
        .map(|o| reference + wrapped(o.transmit_tow - reference))
        .fold(f64::NEG_INFINITY, f64::max);
    let earliest = observations
        .iter()
        .map(|o| reference + wrapped(o.transmit_tow - reference))
        .fold(f64::INFINITY, f64::min);
    if latest - earliest > 0.12 {
        return Err(
            "Satellite transmit times disagree; waiting for consistent navigation timing.".into(),
        );
    }
    let receiver_reference =
        receive_reference.map_or(latest + 0.075, |time| reference + wrapped(time - reference));
    let mut used: Vec<_> = observations.iter().collect();
    for _reject in 0..3 {
        let mut state = [0.; 4];
        let mut covariance = [[0.; 4]; 4];
        let mut geometry = [[0.; 4]; 4];
        let mut rows = Vec::new();
        let mut converged = false;
        for iteration in 0..15 {
            let xyz = [state[0], state[1], state[2]];
            let geod = geodetic(xyz);
            let surface = norm(xyz) > 5.5e6;
            let mut normal = [[0.; 4]; 4];
            let mut rhs = [0.; 4];
            geometry = [[0.; 4]; 4];
            rows.clear();
            for observation in &used {
                let eph = &observation.ephemeris;
                if eph.health != 0
                    || eph.ura >= 15
                    || wrapped(observation.transmit_tow - eph.toe).abs() > 7200.
                {
                    return Err("Unhealthy or expired broadcast ephemeris.".into());
                }
                let (_, clock) = satellite(eph, observation.transmit_tow);
                let (position, _) = satellite(eph, observation.transmit_tow - clock);
                let range = norm(subtract(position, xyz));
                let position = rotate(position, range / C);
                let vector = subtract(position, xyz);
                let range = norm(vector);
                let (az, el) = if surface {
                    azel(xyz, position)
                } else {
                    (0., PI / 2.)
                };
                let atmospheric = if surface {
                    troposphere(geod, el)
                        + iono.map_or(0., |m| {
                            ionosphere(m, geod, az, el, receiver_reference - state[3] / C)
                                * if eph.cnav.is_some() {
                                    (1575.42_f64 / 1227.60).powi(2)
                                } else {
                                    1.
                                }
                        })
                } else {
                    0.
                };
                let pseudorange = (receiver_reference
                    - reference
                    - wrapped(observation.transmit_tow - reference))
                    * C;
                let residual = pseudorange + clock * C - range - state[3] - atmospheric;
                let h = [
                    -vector[0] / range,
                    -vector[1] / range,
                    -vector[2] / range,
                    1.,
                ];
                let code_sigma = (30. * 10f64.powf((40. - observation.cn0) / 20.)).clamp(10., 200.);
                let ura = [
                    2.4f64, 3.4, 4.85, 6.85, 9.65, 13.65, 24., 48., 96., 192., 384., 768., 1536.,
                    3072., 6144.,
                ][eph.ura as usize];
                let sigma =
                    (code_sigma * code_sigma + ura * ura + if iono.is_none() { 225. } else { 25. })
                        .sqrt();
                let weight = 1. / (sigma * sigma);
                for r in 0..4 {
                    rhs[r] += h[r] * residual * weight;
                    for c in 0..4 {
                        normal[r][c] += h[r] * h[c] * weight;
                        geometry[r][c] += h[r] * h[c];
                    }
                }
                rows.push(UsedSatellite {
                    prn: observation.prn,
                    pseudorange_m: pseudorange,
                    transmit_tow: observation.transmit_tow,
                    satellite_clock_s: clock,
                    azimuth_deg: az.to_degrees(),
                    elevation_deg: el.to_degrees(),
                    residual_m: residual,
                    sigma_m: sigma,
                });
            }
            covariance = inverse(normal).ok_or("Satellite geometry is singular.")?;
            let step: [f64; 4] =
                std::array::from_fn(|r| (0..4).map(|c| covariance[r][c] * rhs[c]).sum());
            for i in 0..4 {
                state[i] += step[i];
            }
            if !state.iter().all(|v| v.is_finite()) {
                return Err("Position iteration diverged.".into());
            }
            if iteration > 0 && norm([step[0], step[1], step[2]]) < 0.01 && step[3].abs() < 0.01 {
                converged = true;
                break;
            }
        }
        if !converged {
            return Err("Position solver did not converge.".into());
        }
        let xyz = [state[0], state[1], state[2]];
        if !(5.5e6..7.5e6).contains(&norm(xyz)) {
            return Err("Position solution is outside the supported near-Earth region.".into());
        }
        let score = |r: &UsedSatellite| {
            r.residual_m.abs() / r.sigma_m + if r.elevation_deg < 0. { 1e9 } else { 0. }
        };
        let worst = rows
            .iter()
            .enumerate()
            .max_by(|a, b| score(a.1).total_cmp(&score(b.1)))
            .unwrap()
            .0;
        if used.len() > 4
            && (rows[worst].residual_m.abs() > rows[worst].sigma_m * 6.
                || rows[worst].elevation_deg < 0.)
        {
            used.remove(worst);
            continue;
        }
        let rms = (rows
            .iter()
            .map(|r| r.residual_m * r.residual_m)
            .sum::<f64>()
            / rows.len() as f64)
            .sqrt();
        if rms > 300. || rows.iter().any(|r| r.elevation_deg < 0.) {
            return Err("Pseudorange residuals or horizon checks failed.".into());
        }
        let q = inverse(geometry).ok_or("Cannot calculate dilution of precision.")?;
        let pdop = (q[0][0] + q[1][1] + q[2][2]).sqrt();
        let gdop = (pdop * pdop + q[3][3]).sqrt();
        if !gdop.is_finite() || gdop > 50. {
            return Err("Satellite geometry is too poor for a position fix.".into());
        }
        let geo = geodetic(xyz);
        let (s, c) = geo[0].sin_cos();
        let (sl, cl) = geo[1].sin_cos();
        let east = [-sl, cl, 0.];
        let north = [-s * cl, -s * sl, c];
        let project = |v: [f64; 3], m: [[f64; 4]; 4]| {
            (0..3)
                .flat_map(|r| (0..3).map(move |c| v[r] * m[r][c] * v[c]))
                .sum::<f64>()
        };
        let hdop = (project(east, q) + project(north, q)).max(0.).sqrt();
        let mut gps_tow = receiver_reference - state[3] / C;
        let mut week = reference_week;
        if gps_tow >= 604800. {
            gps_tow -= 604800.;
            week += 1;
        } else if gps_tow < 0. {
            gps_tow += 604800.;
            week -= 1;
        }
        let era = used.iter().all(|o| o.ephemeris.week_era_resolved);
        if !era {
            week = week.rem_euclid(1024);
        }
        return Ok(Fix {
            sample,
            gps_week: week,
            week_era_resolved: era,
            gps_tow,
            latitude: geo[0].to_degrees(),
            longitude: geo[1].to_degrees(),
            altitude_m: geo[2],
            ecef: xyz,
            clock_bias_s: state[3] / C,
            clock_reference_tow: receiver_reference.rem_euclid(604800.),
            gdop,
            pdop,
            hdop,
            residual_rms_m: rms,
            horizontal_sigma_m: (project(east, covariance) + project(north, covariance))
                .max(0.)
                .sqrt(),
            satellites: rows,
            ionosphere_corrected: iono.is_some(),
            troposphere_corrected: true,
            utc_unix_seconds: if era {
                utc_model.and_then(|model| utc(week, gps_tow, model))
            } else {
                None
            },
        });
    }
    Err("Pseudorange consistency checks rejected too many observations.".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transmit_weeks_agree_across_rollover_without_an_external_epoch() {
        assert!(week_agrees(2204, 0.01, 2203, 604799.99, true));
        assert!(week_agrees(2203, 604799.99, 2204, 0.01, true));
        assert!(week_agrees(0, 0.01, 1023, 604799.99, false));
        assert!(week_agrees(1023, 604799.99, 0, 0.01, false));
        assert!(!week_agrees(2203, 0.01, 2203, 604799.99, true));
        assert!(!week_agrees(2204, 100., 2203, 100., true));
    }
    #[test]
    fn geometry_time_wrap_and_earth_rotation() {
        assert_eq!(wrapped(604801.), 1.);
        assert_eq!(wrapped(-604801.), -1.);
        assert!((geodetic([6378137., 0., 0.])[2]).abs() < 1e-8);
        assert!((geodetic([0., 0., 6356752.314245])[0] - PI / 2.).abs() < 1e-10);
        let (az, el) = azel([6378137., 0., 0.], [26_000_000., 0., 0.]);
        assert!(az.is_finite());
        assert!((el - PI / 2.).abs() < 1e-10);
        let p = rotate([20_000_000., 10_000_000., 5_000_000.], 0.075);
        assert!((norm(p) - norm([20_000_000., 10_000_000., 5_000_000.])).abs() < 1e-7);
        assert!(p[0] > 20_000_000. && p[1] < 10_000_000.);
        assert!(solve(&[], 0, None, None).is_err());
    }
}
