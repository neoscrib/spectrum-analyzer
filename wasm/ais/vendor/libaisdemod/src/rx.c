/*
 * Receiver: owns the channels, de-duplicates, delivers messages.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 */

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "internal.h"

#define AIS_VERSION_STR "1.0.0"

/*
 * Both AIS channels sit 25 kHz either side of centre, so the input must span
 * at least 50 kHz plus the channel's own skirts. 96 kHz is the first common
 * rate that does, and it leaves the sister channel comfortably inside the
 * band rather than folded on top of the wanted one.
 */
double ais_rx_min_sample_rate(void) { return 96000.0; }

const char *ais_version(void) { return AIS_VERSION_STR; }

ais_rx_t *ais_rx_create_ex(double sample_rate_hz, const double *offsets_hz,
                           const char *labels, int channel_count)
{
    ais_rx_t *rx;
    int i;

    if (sample_rate_hz < ais_rx_min_sample_rate() || channel_count < 1 ||
        !offsets_hz || !labels)
        return NULL;

    rx = (ais_rx_t *)calloc(1, sizeof(*rx));
    if (!rx)
        return NULL;

    rx->chans = (ais_chan_t *)calloc((size_t)channel_count, sizeof(ais_chan_t));
    if (!rx->chans) {
        free(rx);
        return NULL;
    }
    rx->nchan = channel_count;
    rx->sample_rate = sample_rate_hz;

    /*
     * De-duplication window. Adjacent symbol-phase hypotheses decode the same
     * burst within a few symbols of each other, so anything comfortably longer
     * than one burst (26 ms) and shorter than the AIS reporting interval (2 s
     * at the fastest) works. Half a second is not near either edge.
     */
    rx->dedup_window = (uint64_t)(sample_rate_hz * 0.5);

    for (i = 0; i < channel_count; i++) {
        if (!ais_chan_init(&rx->chans[i], rx, sample_rate_hz,
                           offsets_hz[i], labels[i])) {
            ais_rx_destroy(rx);
            return NULL;
        }
    }
    return rx;
}

ais_rx_t *ais_rx_create(double sample_rate_hz)
{
    /* Tuned to 162.000 MHz: A at 161.975, B at 162.025. */
    static const double offsets[2] = { -25000.0, +25000.0 };
    return ais_rx_create_ex(sample_rate_hz, offsets, "AB", 2);
}

void ais_rx_destroy(ais_rx_t *rx)
{
    int i;

    if (!rx)
        return;
    if (rx->chans) {
        for (i = 0; i < rx->nchan; i++)
            ais_chan_free(&rx->chans[i]);
        free(rx->chans);
    }
    free(rx->conv);
    free(rx);
}

void ais_rx_set_callback(ais_rx_t *rx, ais_message_cb cb, void *user)
{
    rx->cb = cb;
    rx->user = user;
}

void ais_rx_reset(ais_rx_t *rx)
{
    int i;

    for (i = 0; i < rx->nchan; i++)
        ais_chan_reset(&rx->chans[i]);
    memset(rx->recent, 0, sizeof(rx->recent));
    rx->recent_head = 0;
}

uint64_t ais_rx_message_count(const ais_rx_t *rx) { return rx->messages; }

uint64_t ais_rx_channel_count(const ais_rx_t *rx, int index)
{
    if (index < 0 || index >= rx->nchan)
        return 0;
    return rx->chans[index].messages;
}

double ais_rx_channel_offset_hz(const ais_rx_t *rx, int index)
{
    const ais_chan_t *c;

    if (index < 0 || index >= rx->nchan)
        return 0.0;
    c = &rx->chans[index];
    return (double)c->dc * c->working_rate / (2.0 * M_PI);
}

const char *ais_rx_describe(ais_rx_t *rx)
{
    if (rx->nchan > 0) {
        const ais_chan_t *c = &rx->chans[0];
        snprintf(rx->describe, sizeof(rx->describe),
                 "%d ch, %.0f Hz in, %s%d-tap pre, %d-tap channel, "
                 "%.0f Hz working, %.4f sps, %d phases",
                 rx->nchan, rx->sample_rate,
                 c->pre ? "" : "no ", c->pre ? c->pre->ntaps : 0,
                 c->chan->ntaps, c->working_rate, c->sps, AIS_PHASE_COUNT);
    } else {
        rx->describe[0] = '\0';
    }
    return rx->describe;
}

/* ------------------------------------------------------------------------ */
/* Frame arrival                                                            */
/* ------------------------------------------------------------------------ */

static int is_duplicate(ais_rx_t *rx, const char *nmea, char channel)
{
    int i;

    for (i = 0; i < AIS_DEDUP_SLOTS; i++) {
        const ais_dedup_t *d = &rx->recent[i];
        if (d->nmea[0] == '\0')
            continue;
        if (d->channel != channel)
            continue;
        if (rx->sample_pos - d->at > rx->dedup_window)
            continue;
        if (strcmp(d->nmea, nmea) == 0)
            return 1;
    }
    return 0;
}

static void remember(ais_rx_t *rx, const char *nmea, char channel)
{
    ais_dedup_t *d = &rx->recent[rx->recent_head];

    snprintf(d->nmea, sizeof(d->nmea), "%s", nmea);
    d->channel = channel;
    d->at = rx->sample_pos;
    rx->recent_head = (rx->recent_head + 1) % AIS_DEDUP_SLOTS;
}

void ais_rx_on_frame(ais_rx_t *rx, ais_chan_t *c, const uint8_t *bits, int nbits)
{
    uint8_t payload[AIS_MAX_RAW_BITS / 8];
    ais_message_t msg;

    if (!ais_frame_decode(bits, nbits, c->label, &msg,
                          payload, (int)sizeof(payload),
                          rx->nmea, (int)sizeof(rx->nmea)))
        return;

    if (is_duplicate(rx, rx->nmea, c->label))
        return;
    remember(rx, rx->nmea, c->label);

    msg.sample_index = rx->sample_pos;
    rx->messages++;
    c->messages++;
    rx->emitted_this_call++;

    if (rx->cb)
        rx->cb(&msg, rx->user);
}

/* ------------------------------------------------------------------------ */
/* Sample input                                                             */
/* ------------------------------------------------------------------------ */

int ais_rx_process_cf32(ais_rx_t *rx, const float *iq, size_t n)
{
    int i;

    rx->emitted_this_call = 0;
    for (i = 0; i < rx->nchan; i++) {
        /*
         * Each channel walks the same input independently. sample_pos is
         * advanced once afterwards so every channel timestamps against the
         * same clock, and so the de-duplication window means the same thing
         * whichever channel found the burst.
         */
        ais_chan_process(&rx->chans[i], iq, n);
    }
    rx->sample_pos += n;
    return rx->emitted_this_call;
}

int ais_rx_process_cs16(ais_rx_t *rx, const int16_t *iq, size_t n)
{
    /*
     * Converted in blocks rather than one allocation the size of the caller's
     * buffer: a caller handing us a whole file at once should not force a
     * matching allocation, and the block stays in cache.
     *
     * Scale is irrelevant to the discriminator, but dividing by 32768 keeps
     * the numbers in a range where the matched filter and DC tracker behave
     * identically to the cf32 path — which matters because the test suite
     * compares them.
     */
    enum { BLOCK = 8192 };
    size_t done = 0;
    int emitted = 0;

    if (!rx->conv) {
        rx->conv = (float *)malloc(BLOCK * 2 * sizeof(float));
        if (!rx->conv)
            return 0;
        rx->conv_cap = BLOCK;
    }

    while (done < n) {
        size_t take = n - done;
        size_t k;
        if (take > rx->conv_cap)
            take = rx->conv_cap;
        for (k = 0; k < take * 2; k++)
            rx->conv[k] = (float)iq[(done * 2) + k] * (1.0f / 32768.0f);
        emitted += ais_rx_process_cf32(rx, rx->conv, take);
        done += take;
    }
    return emitted;
}
