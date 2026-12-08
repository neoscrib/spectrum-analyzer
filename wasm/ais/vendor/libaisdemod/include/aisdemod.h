/*
 * libaisdemod — AIS receiver: complex baseband IQ in, AIVDM sentences out.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 *
 * WHAT THIS IS
 *
 *   The demodulator half of an AIS receiver, which is the half that does not
 *   otherwise exist under a permissive licence. Permissive AIS *message*
 *   decoders are common (pyais is MIT, libais is Apache-2.0), but every
 *   software demodulator that turns radio samples into bits — gnuais, rtl-ais,
 *   AIS-catcher — is GPL. If you are building something closed, or merely
 *   something you would rather not license virally, you have had to write this
 *   yourself. Now you do not.
 *
 *   Clean-room from ITU-R M.1371 and the public AIVDM format. No GPL AIS
 *   implementation was consulted; see README.md.
 *
 * WHAT IT IS NOT
 *
 *   No SDR drivers, no networking, no database, no map, no config files. It
 *   does one thing so that it stays small enough to audit and boring enough to
 *   depend on. Feed it samples from whatever radio you like.
 *
 * USAGE
 *
 *     static void on_msg(const ais_message_t *m, void *user) {
 *         printf("%s\n", m->nmea);
 *     }
 *
 *     ais_rx_t *rx = ais_rx_create(192000.0);   // tuned to 162.000 MHz
 *     ais_rx_set_callback(rx, on_msg, NULL);
 *     while (read_iq(buf, N))
 *         ais_rx_process_cs16(rx, buf, N);      // N = complex samples
 *     ais_rx_destroy(rx);
 *
 *   Tune the radio to 162.000 MHz: the two AIS channels sit at ±25 kHz either
 *   side of it, and one receiver instance decodes both at once.
 *
 * THREADING
 *
 *   An ais_rx_t is not thread-safe and does not need to be: feed it from one
 *   thread. The callback runs on that thread, inside the process call.
 */

#ifndef AISDEMOD_H
#define AISDEMOD_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ------------------------------------------------------------------------ */
/* Decoded message                                                          */
/* ------------------------------------------------------------------------ */

/*
 * Fields are only filled for message types that carry them. Every optional
 * field has a has_* flag rather than a sentinel, because AIS's own "not
 * available" values are real numbers (heading 511, speed 1023, longitude
 * 181 degrees) and treating them as data is how vessel lists fill with ghost
 * ships parked at the north pole.
 *
 * `nmea` and `payload` point into storage owned by the ais_rx_t and are valid
 * only for the duration of the callback. Copy what you keep.
 */
typedef struct {
    const char *nmea;          /* "!AIVDM,1,1,,A,<armoured>,0*5C", NUL-terminated */
    char        channel;       /* 'A' (161.975 MHz) or 'B' (162.025 MHz)          */

    uint8_t     type;          /* message type, 1..27                             */
    uint8_t     repeat_indicator;
    uint32_t    mmsi;

    const uint8_t *payload;    /* raw frame payload, CRC already stripped         */
    uint16_t    payload_bits;

    /* Position report fields (types 1, 2, 3, 18, 19, 27).
     *
     * Type 27 (long range, channels 75/76) carries a DELIBERATELY COARSE fix:
     * position to 1/10 minute (~185 m) rather than 1/10000, and speed and
     * course as whole units. The fields below are filled the same way, so
     * check `type` before comparing a type 27 position against a type 1. */
    int         has_position;
    double      lat, lon;      /* degrees, WGS84                                  */
    int         has_sog;
    double      sog;           /* knots                                           */
    int         has_cog;
    double      cog;           /* degrees true                                    */
    int         has_heading;
    int         heading;       /* degrees true                                    */
    int         has_rot;
    double      rot;           /* degrees per minute, sign = turn direction       */
    int         nav_status;    /* 0..15, or -1 when the type does not carry it    */

    /* Static and voyage fields (types 5, 19, 24). Empty string when absent. */
    char        name[21];
    char        callsign[8];
    char        destination[21];
    int         ship_type;     /* 0..99, or -1                                    */

    /* Where in the stream this message was found, in complex samples since the
     * receiver was created. Divide by the sample rate for seconds. Useful for
     * timestamping without imposing a clock on the caller. */
    uint64_t    sample_index;
} ais_message_t;

typedef void (*ais_message_cb)(const ais_message_t *msg, void *user);

/* ------------------------------------------------------------------------ */
/* Receiver                                                                 */
/* ------------------------------------------------------------------------ */

typedef struct ais_rx ais_rx_t;

/*
 * Create a receiver for the standard AIS pair, tuned to 162.000 MHz:
 * channel A at -25 kHz, channel B at +25 kHz.
 *
 * Returns NULL if sample_rate_hz is below ais_rx_min_sample_rate() (the span
 * needed to hold both channels) or on allocation failure.
 */
ais_rx_t *ais_rx_create(double sample_rate_hz);

/*
 * Create a receiver over an arbitrary set of channels, for non-standard plans
 * (a single channel, an inland-AIS pair, a different centre). `offsets_hz`
 * gives each channel's offset from the tuned centre and `labels` its one-char
 * name as it appears in the AIVDM sentence.
 *
 * The channel filter is fixed to the ITU 25 kHz plan, so offsets closer than
 * 25 kHz will not be separated.
 */
ais_rx_t *ais_rx_create_ex(double sample_rate_hz,
                           const double *offsets_hz,
                           const char *labels,
                           int channel_count);

void ais_rx_destroy(ais_rx_t *rx);

/* The callback fires once per CRC-valid message, from inside a process call. */
void ais_rx_set_callback(ais_rx_t *rx, ais_message_cb cb, void *user);

/*
 * Feed interleaved complex samples: I, Q, I, Q, ...
 * `complex_samples` counts PAIRS, so the arrays hold 2 * complex_samples
 * values. Scaling is irrelevant — the discriminator is amplitude-blind — so
 * int16 full scale, ±1.0 float, or anything else all work.
 *
 * Returns the number of messages emitted during the call.
 */
int ais_rx_process_cf32(ais_rx_t *rx, const float *iq, size_t complex_samples);
int ais_rx_process_cs16(ais_rx_t *rx, const int16_t *iq, size_t complex_samples);

/* Clear all filter and framer state, as after a retune or a stream gap. */
void ais_rx_reset(ais_rx_t *rx);

/* ------------------------------------------------------------------------ */
/* Introspection                                                            */
/* ------------------------------------------------------------------------ */

/* Lowest usable input rate, in Hz. Both channels plus their skirts must fit. */
double ais_rx_min_sample_rate(void);

/* Total CRC-valid messages emitted since creation (after de-duplication). */
uint64_t ais_rx_message_count(const ais_rx_t *rx);

/* Per-channel message count; `index` is 0-based in creation order. */
uint64_t ais_rx_channel_count(const ais_rx_t *rx, int index);

/*
 * Estimated carrier frequency offset for a channel, in Hz — transmitter error
 * plus your own tuning error. AIS permits ±500 Hz; a reading far outside that
 * usually means the receiver is mistuned rather than the ship.
 */
double ais_rx_channel_offset_hz(const ais_rx_t *rx, int index);

/* Human-readable filter geometry, for logs. Points into the receiver. */
const char *ais_rx_describe(ais_rx_t *rx);

/* Library version, e.g. "1.0.0". */
const char *ais_version(void);

#ifdef __cplusplus
}
#endif

#endif /* AISDEMOD_H */
