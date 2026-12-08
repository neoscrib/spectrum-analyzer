/*
 * libaisdemod internals. Not installed, not part of the ABI.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 */

#ifndef AISDEMOD_INTERNAL_H
#define AISDEMOD_INTERNAL_H

#include <stddef.h>
#include <stdint.h>
#include "aisdemod.h"

/* Fixed by ITU-R M.1371. */
#define AIS_BAUD            9600.0
#define AIS_CHANNEL_SPACING 25000.0

/*
 * Symbol-phase hypotheses, ~1/8 symbol apart. MEASURED: raising this to 16 or
 * 32 moves the decode rate by less than 1% on a 710-message ground-truth
 * scenario, because the GMSK eye is wide enough that 8 already straddle it.
 */
#define AIS_PHASE_COUNT 8

/*
 * Corner of the frequency-offset tracker, in Hz. MEASURED, not guessed: at
 * 50 Hz the time constant (~3 ms) is short against a 26 ms burst, so it tracks
 * the DATA rather than the carrier offset. That cost ~4 dB and produced an
 * irreducible 4.2% packet-error floor that no amount of SNR would clear — the
 * signature of a self-inflicted impairment rather than noise. Anywhere between
 * 1 and 50 Hz measures within 1% of this; 50 Hz and above is measurably worse.
 */
#define AIS_DC_CORNER_HZ 20.0

/* Longest raw frame we will hold: 5 slots x 256 bits, generous over the
 * 168-bit common case. Anything longer is noise that contained a flag. */
#define AIS_MAX_RAW_BITS 1400
#define AIS_MIN_FRAME_BITS (24 + 16)

/* Largest AIVDM sentence we can emit. A single AIS burst never approaches the
 * 82-char NMEA limit at the lengths we decode, so no fragmentation is needed. */
#define AIS_NMEA_MAX 128

/* ------------------------------------------------------------------------ */
/* Decimating FIR                                                           */
/* ------------------------------------------------------------------------ */

/*
 * Kaiser-windowed linear-phase FIR with integer decimation.
 *
 * History lives in a DOUBLED buffer so the convolution window is always
 * contiguous and the inner loop is a flat dot product. Wrap handling in the
 * inner loop costs more than the filter arithmetic does.
 */
typedef struct {
    float  *taps;
    float  *hist_i;      /* 2 * ntaps */
    float  *hist_q;
    int     ntaps;
    int     pos;
    int     count;
    int     decim;
    double  out_rate;
} ais_fir_t;

ais_fir_t *ais_fir_create(double in_rate, int decim,
                          double fpass, double fstop, double stopband_db);
void ais_fir_destroy(ais_fir_t *f);
void ais_fir_reset(ais_fir_t *f);

/* Push one complex sample. On decimation ticks, returns 1 and writes the
 * filtered output through the oi and oq pointers. */
int ais_fir_push(ais_fir_t *f, float i, float q, float *oi, float *oq);

/* ------------------------------------------------------------------------ */
/* HDLC framer                                                              */
/* ------------------------------------------------------------------------ */

typedef void (*ais_frame_cb)(const uint8_t *bits, int nbits, void *user);

typedef struct {
    uint16_t     shift;                    /* last 8 bits, LSB = newest */
    uint8_t      raw[AIS_MAX_RAW_BITS];    /* still stuffed, since last flag */
    int          n;
    int          in_frame;
    ais_frame_cb cb;
    void        *user;
} ais_framer_t;

void ais_framer_init(ais_framer_t *f, ais_frame_cb cb, void *user);
void ais_framer_reset(ais_framer_t *f);
void ais_framer_push(ais_framer_t *f, uint8_t bit);

/* Remove the stuffed 0 after each run of five 1s. Returns output length, or
 * -1 if a sixth 1 appears inside data (a flag or abort, never a valid frame). */
int ais_destuff(const uint8_t *in, int n, uint8_t *out, int out_cap);

uint16_t ais_crc16(const uint8_t *bytes, int n);

/* ------------------------------------------------------------------------ */
/* One channel                                                              */
/* ------------------------------------------------------------------------ */

typedef struct {
    char        label;
    double      nco_phase, nco_step;
    ais_fir_t  *pre;                 /* may be NULL at low input rates */
    ais_fir_t  *chan;
    double      working_rate, sps;

    float       last_i, last_q;
    float       dc, dc_alpha;

    float      *mf_taps;
    float      *mf_hist;
    int         mf_n, mf_pos;

    double      phase_acc[AIS_PHASE_COUNT];
    uint8_t     prev_bit[AIS_PHASE_COUNT];
    uint8_t     have_prev[AIS_PHASE_COUNT];
    ais_framer_t framers[AIS_PHASE_COUNT];

    uint64_t    messages;
    struct ais_rx *rx;               /* owner, for the message callback */

    /*
     * TEST-ONLY tap on the NRZI-decoded bit stream, before framing. Exists so
     * the bench can measure raw BER — the metric everyone else publishes —
     * instead of only packet error rate. NULL in normal use and checked once
     * per symbol per phase, which is unmeasurable against the per-sample
     * filtering. Internal deliberately: it is not part of the public ABI and
     * no application should need it.
     */
    void      (*bit_tap)(int phase, uint8_t bit, void *user);
    void       *bit_tap_user;
} ais_chan_t;

int  ais_chan_init(ais_chan_t *c, struct ais_rx *rx,
                   double in_rate, double offset_hz, char label);
void ais_chan_free(ais_chan_t *c);
void ais_chan_reset(ais_chan_t *c);
void ais_chan_process(ais_chan_t *c, const float *iq, size_t n);

/* ------------------------------------------------------------------------ */
/* Receiver                                                                 */
/* ------------------------------------------------------------------------ */

/*
 * De-duplication is not optional. Adjacent symbol-phase hypotheses routinely
 * decode the same burst, so without this every message is delivered three to
 * five times. The window is expressed in samples so the library needs no clock.
 */
#define AIS_DEDUP_SLOTS 32

typedef struct {
    char     nmea[AIS_NMEA_MAX];
    char     channel;
    uint64_t at;
} ais_dedup_t;

struct ais_rx {
    ais_chan_t     *chans;
    int             nchan;
    double          sample_rate;
    uint64_t        sample_pos;
    uint64_t        messages;

    ais_message_cb  cb;
    void           *user;

    ais_dedup_t     recent[AIS_DEDUP_SLOTS];
    int             recent_head;
    uint64_t        dedup_window;    /* samples */

    float          *conv;            /* int16 -> float staging */
    size_t          conv_cap;

    char            nmea[AIS_NMEA_MAX];
    char            describe[192];
    int             emitted_this_call;
};

/* Called by a channel when one of its framers produces a candidate frame. */
void ais_rx_on_frame(struct ais_rx *rx, ais_chan_t *c,
                     const uint8_t *bits, int nbits);

/* Frame -> message. Returns 1 if `out` was filled, 0 if the frame was junk. */
int ais_frame_decode(const uint8_t *bits, int nbits, char channel,
                     ais_message_t *out, uint8_t *payload_buf, int payload_cap,
                     char *nmea_buf, int nmea_cap);

#endif /* AISDEMOD_INTERNAL_H */
