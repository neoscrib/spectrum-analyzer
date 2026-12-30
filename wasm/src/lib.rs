//! Independently built decoder modules. Each release build enables one feature.
//! Shared source primitives are dead-stripped; the high-rate channelizer is a
//! separate runtime module used by WFM, AM, WWV, OOK and rtl_433.
#[allow(dead_code)]
mod dsp;
#[cfg(feature = "nxdn")]
mod nxdn;
#[cfg(feature = "nxdn")]
pub use nxdn::{NxdnReceiver, NxdnTestSource};
#[cfg(feature = "same")]
mod same;
#[allow(unused_imports)]
use dsp::{AUDIO_RATE, Downconverter, Fir, IF_RATE, INPUT_RATE, lowpass};
#[cfg(feature = "same")]
pub use same::SameDecoder;
#[cfg(feature = "gps")]
mod gps;
#[cfg(feature = "gps")]
pub use gps::{GpsReceiver, GpsSearch, GpsTestSource};
#[cfg(feature = "core")]
mod channelizer;
#[cfg(feature = "core")]
pub use channelizer::{Channelizer, IqChannelizer};
#[cfg(feature = "wfm")]
mod rds;
#[cfg(feature = "wfm")]
mod wfm;
#[cfg(feature = "wfm")]
pub use wfm::WfmDecoder;
#[cfg(any(feature = "am", feature = "wwv"))]
mod am;
#[cfg(feature = "am")]
pub use am::AmDecoder;
#[cfg(feature = "wwv")]
mod wwv;
#[cfg(feature = "wwv")]
pub use wwv::WwvDecoder;
#[cfg(feature = "ook")]
mod ook;
#[cfg(feature = "ook")]
pub use ook::OokDecoder;
#[cfg(feature = "nfm")]
mod nfm;
#[cfg(feature = "nfm")]
mod squelch;
#[cfg(feature = "nfm")]
pub use nfm::NfmDecoder;
#[cfg(feature = "p25")]
mod p25_trunking;
#[cfg(feature = "p25")]
pub use p25_trunking::Receiver;
#[cfg(feature = "dmr-voice")]
mod dmr_voice;
#[cfg(feature = "dmr-voice")]
pub use dmr_voice::DmrVocoder;
#[cfg(feature = "goes")]
mod goes;
#[cfg(feature = "goes")]
pub use goes::{GoesReceiver, inflate_emwin, rice_line};
