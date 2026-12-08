/*
 * Kaiser-windowed decimating FIR.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 *
 * The filter is DESIGNED TO A SPEC rather than hand-tuned, because the AIS
 * channel plan gives us exact numbers to hit and getting them wrong fails
 * silently. Both the Kaiser beta and the tap count follow from the required
 * stopband attenuation and transition width, so asking for 80 dB at 12.5 kHz
 * produces a filter that actually delivers it.
 *
 * See demod.c for why the specification is what it is.
 */

#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "internal.h"

/* Modified Bessel function of the first kind, order 0. Series converges fast
 * for the beta range we use (roughly 5 to 8). */
static double bessel_i0(double x)
{
    double sum = 1.0, term = 1.0;
    int k;
    for (k = 1; k < 40; k++) {
        double t = x / (2.0 * (double)k);
        term *= t * t;
        sum += term;
        if (term < sum * 1e-16)
            break;
    }
    return sum;
}

static float *kaiser_lowpass(double in_rate, double fpass, double fstop,
                             double stopband_db, int *ntaps_out)
{
    double beta, dw, fc, mid, i0b, sum = 0.0;
    int n, k;
    float *h;

    if (stopband_db > 50.0)
        beta = 0.1102 * (stopband_db - 8.7);
    else if (stopband_db >= 21.0)
        beta = 0.5842 * pow(stopband_db - 21.0, 0.4) + 0.07886 * (stopband_db - 21.0);
    else
        beta = 0.0;

    dw = 2.0 * M_PI * (fstop - fpass) / in_rate;
    n = (int)ceil((stopband_db - 8.0) / (2.285 * dw));
    if (n < 9)
        n = 9;
    n |= 1;                      /* odd length gives an exact centre tap */

    h = (float *)malloc((size_t)n * sizeof(float));
    if (!h)
        return NULL;

    fc = (fpass + fstop) / 2.0;
    mid = (double)(n / 2);
    i0b = bessel_i0(beta);

    for (k = 0; k < n; k++) {
        double x = (double)k - mid;
        double sinc = (x == 0.0) ? 2.0 * fc / in_rate
                                 : sin(2.0 * M_PI * fc * x / in_rate) / (M_PI * x);
        double r = 2.0 * (double)k / (double)(n - 1) - 1.0;
        double arg = 1.0 - r * r;
        double w = bessel_i0(beta * sqrt(arg > 0.0 ? arg : 0.0)) / i0b;
        double v = sinc * w;
        h[k] = (float)v;
        sum += v;
    }
    if (sum != 0.0) {            /* unity DC gain */
        for (k = 0; k < n; k++)
            h[k] = (float)(h[k] / sum);
    }

    *ntaps_out = n;
    return h;
}

ais_fir_t *ais_fir_create(double in_rate, int decim,
                          double fpass, double fstop, double stopband_db)
{
    ais_fir_t *f = (ais_fir_t *)calloc(1, sizeof(*f));
    if (!f)
        return NULL;

    f->taps = kaiser_lowpass(in_rate, fpass, fstop, stopband_db, &f->ntaps);
    if (!f->taps) {
        free(f);
        return NULL;
    }
    f->hist_i = (float *)calloc((size_t)f->ntaps * 2, sizeof(float));
    f->hist_q = (float *)calloc((size_t)f->ntaps * 2, sizeof(float));
    if (!f->hist_i || !f->hist_q) {
        ais_fir_destroy(f);
        return NULL;
    }
    f->decim = decim;
    f->out_rate = in_rate / (double)decim;
    return f;
}

void ais_fir_destroy(ais_fir_t *f)
{
    if (!f)
        return;
    free(f->taps);
    free(f->hist_i);
    free(f->hist_q);
    free(f);
}

void ais_fir_reset(ais_fir_t *f)
{
    memset(f->hist_i, 0, (size_t)f->ntaps * 2 * sizeof(float));
    memset(f->hist_q, 0, (size_t)f->ntaps * 2 * sizeof(float));
    f->pos = 0;
    f->count = 0;
}

int ais_fir_push(ais_fir_t *f, float i, float q, float *oi, float *oq)
{
    const int n = f->ntaps;
    const float *t;
    const float *hi, *hq;
    float ai = 0.0f, aq = 0.0f;
    int k;

    /* Write each sample twice, n apart, so any window of n starting at pos is
     * contiguous no matter where the write pointer sits. */
    f->hist_i[f->pos] = i;
    f->hist_i[f->pos + n] = i;
    f->hist_q[f->pos] = q;
    f->hist_q[f->pos + n] = q;
    if (++f->pos == n)
        f->pos = 0;

    if (++f->count < f->decim)
        return 0;
    f->count = 0;

    t = f->taps;
    hi = f->hist_i + f->pos;
    hq = f->hist_q + f->pos;
    for (k = 0; k < n; k++) {
        ai += hi[k] * t[k];
        aq += hq[k] * t[k];
    }
    *oi = ai;
    *oq = aq;
    return 1;
}
