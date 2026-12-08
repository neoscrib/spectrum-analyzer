/*
 * GMSK demodulator, one AIS channel.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 *
 * ITU-R M.1371 section 2.2: GMSK, BT = 0.4, modulation index 0.5, 9600 bit/s
 * in a 25 kHz channel.
 *
 *   IQ --NCO--> wideband decimator --> channel filter (/2) --> discriminator
 *                                                                    |
 *                                       Gaussian matched filter <----+
 *                                                    |
 *                             N parallel symbol-phase hypotheses
 *                                                    |
 *                                 slice -> NRZI -> HDLC framer (one per phase)
 *
 * FILTERING, designed to the ITU channel plan rather than to taste.
 *
 *   The two AIS channels are 50 kHz apart, and the one you are not decoding is
 *   frequently the STRONGER of the two. Anything that lets it through, or
 *   worse aliases it into the passband while decimating, buries the wanted
 *   channel. The first version of this decoder used a boxcar decimator and
 *   decoded exactly nothing — a total failure that looked like a subtle bug.
 *
 *     passband edge   7.0 kHz   GMSK at 9600 baud, BT 0.4, carries ~99% of
 *                               its energy inside +/-7 kHz
 *     stopband edge  12.5 kHz   half the 25 kHz ITU spacing, the channel edge
 *     attenuation      80 dB    Kaiser, beta 7.857
 *
 *   Measured response of the realised design:
 *     passband ripple to 7 kHz   +0.001 dB
 *     12.5 kHz (channel edge)    -82 dB
 *     50.0 kHz (sister channel)  -111.6 dB
 *
 *   It runs as two stages. A cheap wideband decimator drops the input to about
 *   125 kHz first, so the sharp filter is designed at a low rate where the same
 *   transition in Hz costs a fraction of the taps: 114 instead of 229 at
 *   250 kS/s, and 114 instead of roughly 1800 at 2 MS/s.
 *
 * TIMING is parallel symbol phases, not a tracking loop.
 *
 *   AIS bursts are about 26 ms, roughly 256 symbols. A Gardner or early-late
 *   loop spends part of every burst acquiring, and any burst it fails to
 *   acquire in time is lost outright. Running every candidate phase at once
 *   costs a few integer operations per sample and has NO acquisition time: the
 *   correct phase is already running when the first flag arrives. Each
 *   hypothesis carries its own fractional accumulator, so a non-integer
 *   samples-per-symbol (6.5104 at 250 kS/s) tracks exactly.
 *
 * FREQUENCY OFFSET is tracked out slowly.
 *
 *   AIS transmitters are permitted +/-500 Hz and receiver error adds to it.
 *   The offset biases the discriminator output and walks the slicer off the
 *   eye. A slow high-pass removes it: invisible on a strong local signal,
 *   decisive on a distant one. See internal.h for why the corner is 20 Hz and
 *   what happens when it is faster.
 *
 * POLARITY needs no handling at all. NRZI codes data as transitions, so
 * inverting every symbol leaves the decoded bits identical. Spectral inversion
 * or swapped I/Q costs nothing here.
 */

#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "internal.h"

/* Matched filter for the GMSK frequency pulse: a Gaussian of the same BT. */
static float *gaussian_taps(double bt, double sps, int *n_out)
{
    int n = (int)lround(3.0 * sps);
    int i;
    double sigma, mid, sum = 0.0;
    float *t;

    if (n < 3)
        n = 3;
    n |= 1;

    t = (float *)malloc((size_t)n * sizeof(float));
    if (!t)
        return NULL;

    sigma = sps * sqrt(log(2.0)) / (2.0 * M_PI * bt);
    mid = (double)(n / 2);
    for (i = 0; i < n; i++) {
        double x = ((double)i - mid) / sigma;
        double v = exp(-0.5 * x * x);
        t[i] = (float)v;
        sum += v;
    }
    if (sum > 0.0) {
        for (i = 0; i < n; i++)
            t[i] = (float)(t[i] / sum);
    }
    *n_out = n;
    return t;
}

/* Trampoline from a framer to the receiver's message path. */
static void chan_on_frame(const uint8_t *bits, int nbits, void *user)
{
    ais_chan_t *c = (ais_chan_t *)user;
    ais_rx_on_frame(c->rx, c, bits, nbits);
}

int ais_chan_init(ais_chan_t *c, struct ais_rx *rx,
                  double in_rate, double offset_hz, char label)
{
    int pre = 1, k;
    double mid_rate;

    memset(c, 0, sizeof(*c));
    c->rx = rx;
    c->label = label;
    c->nco_step = -2.0 * M_PI * offset_hz / in_rate;

    /*
     * Stage 1: cheap wideband decimation toward ~125 kHz so the sharp filter
     * can be designed at a low rate. Its own stopband only has to stop energy
     * that would fold onto our channel, so the transition is enormous and it
     * costs very few taps.
     */
    while (in_rate / (double)(pre * 2) >= 100000.0)
        pre *= 2;
    if (pre > 1) {
        double out_rate = in_rate / (double)pre;
        c->pre = ais_fir_create(in_rate, pre, 15000.0, out_rate / 2.0 - 15000.0, 60.0);
        if (!c->pre)
            return 0;
    }
    mid_rate = in_rate / (double)pre;

    /* Stage 2: the AIS channel filter, to spec, decimating by 2. */
    c->chan = ais_fir_create(mid_rate, 2, 7000.0, AIS_CHANNEL_SPACING / 2.0, 80.0);
    if (!c->chan)
        return 0;

    c->working_rate = c->chan->out_rate;
    c->sps = c->working_rate / AIS_BAUD;

    c->dc_alpha = (float)(1.0 - exp(-2.0 * M_PI * AIS_DC_CORNER_HZ / c->working_rate));

    c->mf_taps = gaussian_taps(0.4, c->sps, &c->mf_n);
    if (!c->mf_taps)
        return 0;
    c->mf_hist = (float *)calloc((size_t)c->mf_n, sizeof(float));
    if (!c->mf_hist)
        return 0;

    for (k = 0; k < AIS_PHASE_COUNT; k++) {
        c->phase_acc[k] = c->sps * (double)k / (double)AIS_PHASE_COUNT;
        ais_framer_init(&c->framers[k], chan_on_frame, c);
    }
    return 1;
}

void ais_chan_free(ais_chan_t *c)
{
    ais_fir_destroy(c->pre);
    ais_fir_destroy(c->chan);
    free(c->mf_taps);
    free(c->mf_hist);
    memset(c, 0, sizeof(*c));
}

void ais_chan_reset(ais_chan_t *c)
{
    int k;
    c->nco_phase = 0.0;
    if (c->pre)
        ais_fir_reset(c->pre);
    ais_fir_reset(c->chan);
    c->last_i = c->last_q = 0.0f;
    c->dc = 0.0f;
    memset(c->mf_hist, 0, (size_t)c->mf_n * sizeof(float));
    c->mf_pos = 0;
    for (k = 0; k < AIS_PHASE_COUNT; k++) {
        c->phase_acc[k] = c->sps * (double)k / (double)AIS_PHASE_COUNT;
        c->have_prev[k] = 0;
        c->prev_bit[k] = 0;
        ais_framer_reset(&c->framers[k]);
    }
}

void ais_chan_process(ais_chan_t *c, const float *iq, size_t count)
{
    size_t n;

    for (n = 0; n < count; n++) {
        float si, sq, ri, rq, mi, mq, ci, cq, di, dq, f, m;
        int k, j, t;

        /* NCO: bring this channel to baseband. */
        si = (float)cos(c->nco_phase);
        sq = (float)sin(c->nco_phase);
        c->nco_phase += c->nco_step;
        if (c->nco_phase < -M_PI)
            c->nco_phase += 2.0 * M_PI;
        if (c->nco_phase > M_PI)
            c->nco_phase -= 2.0 * M_PI;

        ri = iq[2 * n];
        rq = iq[2 * n + 1];
        mi = ri * si - rq * sq;
        mq = ri * sq + rq * si;

        if (c->pre) {
            float pi_, pq_;
            if (!ais_fir_push(c->pre, mi, mq, &pi_, &pq_))
                continue;
            mi = pi_;
            mq = pq_;
        }
        if (!ais_fir_push(c->chan, mi, mq, &ci, &cq))
            continue;

        /* FM discriminator: arg(z * conj(z_prev)). */
        di = ci * c->last_i + cq * c->last_q;
        dq = cq * c->last_i - ci * c->last_q;
        c->last_i = ci;
        c->last_q = cq;
        f = (di == 0.0f && dq == 0.0f) ? 0.0f : atan2f(dq, di);

        /* Track out transmitter and tuning frequency offset. */
        c->dc += c->dc_alpha * (f - c->dc);
        f -= c->dc;

        /* Gaussian matched filter. */
        c->mf_hist[c->mf_pos] = f;
        if (++c->mf_pos == c->mf_n)
            c->mf_pos = 0;
        m = 0.0f;
        j = c->mf_pos;
        for (t = 0; t < c->mf_n; t++) {
            m += c->mf_hist[j] * c->mf_taps[t];
            if (++j == c->mf_n)
                j = 0;
        }

        /* Every symbol phase, in parallel. */
        {
            uint8_t bit = (m >= 0.0f) ? 1 : 0;
            for (k = 0; k < AIS_PHASE_COUNT; k++) {
                c->phase_acc[k] -= 1.0;
                if (c->phase_acc[k] > 0.0)
                    continue;
                c->phase_acc[k] += c->sps;
                if (c->have_prev[k]) {
                    /* NRZI: 1 means no transition, 0 means a transition. */
                    uint8_t nrz = (uint8_t)(bit == c->prev_bit[k] ? 1 : 0);
                    if (c->bit_tap)
                        c->bit_tap(k, nrz, c->bit_tap_user);
                    ais_framer_push(&c->framers[k], nrz);
                } else {
                    c->have_prev[k] = 1;
                }
                c->prev_bit[k] = bit;
            }
        }
    }
}
