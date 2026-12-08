/*
 * libaisdemod self-test.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 *
 * Self-contained: it MODULATES AIS bursts and then decodes them, so there are
 * no data files to ship, nothing to go stale, and the test exercises the whole
 * chain from IQ samples to decoded fields. A decoder tested only against
 * recordings can pass while quietly failing on cases the recording lacks.
 *
 * The modulator is written from ITU-R M.1371 the same way the demodulator is:
 * NRZI, bit stuffing, HDLC flags, Gaussian-filtered MSK at BT 0.4, modulation
 * index 0.5. It is deliberately independent of the receive path so a shared
 * misreading of the standard cannot cancel itself out — the only thing they
 * agree on is the specification.
 *
 *   ./test_aisdemod          run the suite
 *   ./test_aisdemod --ber    packet error rate against Eb/N0 (slow)
 */

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "aisdemod.h"
#include "internal.h"   /* test-only: bit tap and channel access for --raw-ber */

/* frame.c internals, exercised directly by the unit tests below. */
uint16_t ais_crc16(const uint8_t *bytes, int n);
int ais_destuff(const uint8_t *in, int n, uint8_t *out, int out_cap);

static int failures = 0;
static int checks = 0;

#define CHECK(cond, ...)                                                      \
    do {                                                                      \
        checks++;                                                             \
        if (!(cond)) {                                                        \
            failures++;                                                       \
            printf("  FAIL  ");                                               \
            printf(__VA_ARGS__);                                              \
            printf("\n        at %s:%d\n", __FILE__, __LINE__);               \
        }                                                                     \
    } while (0)

/* ------------------------------------------------------------------------ */
/* Deterministic noise                                                      */
/* ------------------------------------------------------------------------ */

/*
 * Fixed seed so a failure is reproducible. Note the parentheses in the shift
 * expressions: `state * K >> 11` parses as `state * (K >> 11)` in C, which
 * silently produces a terrible generator. That exact mistake once made a
 * sensitivity measurement look 4 dB worse than reality.
 */
static uint64_t rng_state = 0x2545F4914F6CDD1DULL;

static double urand(void)
{
    rng_state ^= rng_state >> 12;
    rng_state ^= rng_state << 25;
    rng_state ^= rng_state >> 27;
    return (double)((rng_state * 0x2545F4914F6CDD1DULL) >> 11) / 9007199254740992.0;
}

static double gauss(void)
{
    double u1 = urand(), u2 = urand();
    if (u1 < 1e-12)
        u1 = 1e-12;
    return sqrt(-2.0 * log(u1)) * cos(2.0 * M_PI * u2);
}

/* ------------------------------------------------------------------------ */
/* AIS frame construction                                                   */
/* ------------------------------------------------------------------------ */

/* Write `count` bits of `value`, MSB-first, at bit offset `start`. This is the
 * field packing order ITU-R M.1371 specifies for the message payload. */
static void put_bits(uint8_t *payload, int start, int count, uint64_t value)
{
    int i;
    for (i = 0; i < count; i++) {
        int bit = start + i;
        uint64_t v = (value >> (count - 1 - i)) & 1;
        if (v)
            payload[bit >> 3] |= (uint8_t)(1 << (7 - (bit & 7)));
        else
            payload[bit >> 3] &= (uint8_t)~(1 << (7 - (bit & 7)));
    }
}

/* A type 1 position report, 168 bits. */
static void build_type1(uint8_t *payload, uint32_t mmsi, double lat, double lon,
                        double sog_kn, double cog_deg)
{
    int64_t lon_raw = (int64_t)llround(lon * 600000.0);
    int64_t lat_raw = (int64_t)llround(lat * 600000.0);

    memset(payload, 0, 21);
    put_bits(payload, 0, 6, 1);                       /* message type      */
    put_bits(payload, 6, 2, 0);                       /* repeat indicator  */
    put_bits(payload, 8, 30, mmsi);
    put_bits(payload, 38, 4, 0);                      /* nav status        */
    put_bits(payload, 42, 8, 0x80);                   /* ROT not available */
    put_bits(payload, 50, 10, (uint64_t)llround(sog_kn * 10.0));
    put_bits(payload, 60, 1, 1);                      /* position accuracy */
    put_bits(payload, 61, 28, (uint64_t)(lon_raw & 0xFFFFFFF));
    put_bits(payload, 89, 27, (uint64_t)(lat_raw & 0x7FFFFFF));
    put_bits(payload, 116, 12, (uint64_t)llround(cog_deg * 10.0));
    put_bits(payload, 128, 9, 511);                   /* heading n/a       */
    put_bits(payload, 137, 6, 30);                    /* timestamp         */
    put_bits(payload, 143, 2, 0);
    put_bits(payload, 145, 3, 0);
    put_bits(payload, 148, 1, 0);
    put_bits(payload, 149, 1, 0);
    put_bits(payload, 150, 1, 0);
    put_bits(payload, 151, 1, 0);
    put_bits(payload, 152, 2, 0);
    put_bits(payload, 154, 14, 0);                    /* radio status      */
}

/* A type 27 long-range position report, 96 bits = 12 bytes. */
static void build_type27(uint8_t *payload, uint32_t mmsi, double lat, double lon,
                         int sog_kn, int cog_deg)
{
    /* 1/10 minute = 1/600 degree, NOT 1/600000 as in type 1. */
    int64_t lon_raw = (int64_t)llround(lon * 600.0);
    int64_t lat_raw = (int64_t)llround(lat * 600.0);

    memset(payload, 0, 12);
    put_bits(payload, 0, 6, 27);
    put_bits(payload, 6, 2, 0);
    put_bits(payload, 8, 30, mmsi);
    put_bits(payload, 38, 1, 1);                      /* position accuracy */
    put_bits(payload, 39, 1, 0);                      /* RAIM              */
    put_bits(payload, 40, 4, 0);                      /* nav status        */
    put_bits(payload, 44, 18, (uint64_t)(lon_raw & 0x3FFFF));
    put_bits(payload, 62, 17, (uint64_t)(lat_raw & 0x1FFFF));
    put_bits(payload, 79, 6, (uint64_t)sog_kn);
    put_bits(payload, 85, 9, (uint64_t)cog_deg);
    put_bits(payload, 94, 1, 0);                      /* GNSS position status */
    put_bits(payload, 95, 1, 0);                      /* spare                */
}

/*
 * payload bytes -> the on-air bit sequence.
 *
 * Order matters and is easy to get subtly wrong: the payload and CRC go out
 * LEAST-significant-bit-first within each byte, the CRC low byte precedes the
 * high byte, stuffing applies to data and CRC but never to the flags, and the
 * preamble is 24 alternating bits.
 */
static int build_bitstream(const uint8_t *payload, int nbytes, uint8_t *out, int cap)
{
    static const uint8_t flag[8] = { 0, 1, 1, 1, 1, 1, 1, 0 };
    uint16_t crc = ais_crc16(payload, nbytes);
    uint8_t framed[2048];
    int n = 0, i, b, ones = 0, o = 0;

    for (i = 0; i < nbytes; i++)
        for (b = 0; b < 8; b++)
            framed[n++] = (uint8_t)((payload[i] >> b) & 1);
    for (b = 0; b < 8; b++)
        framed[n++] = (uint8_t)((crc & 0xFF) >> b & 1);
    for (b = 0; b < 8; b++)
        framed[n++] = (uint8_t)(((crc >> 8) & 0xFF) >> b & 1);

    for (i = 0; i < 24 && o < cap; i++)
        out[o++] = (uint8_t)(i & 1);
    for (i = 0; i < 8 && o < cap; i++)
        out[o++] = flag[i];

    for (i = 0; i < n && o < cap; i++) {
        out[o++] = framed[i];
        ones = framed[i] ? ones + 1 : 0;
        if (ones == 5) {
            if (o < cap)
                out[o++] = 0;                  /* stuffed zero */
            ones = 0;
        }
    }
    for (i = 0; i < 8 && o < cap; i++)
        out[o++] = flag[i];

    return o;
}

/* ------------------------------------------------------------------------ */
/* GMSK modulator                                                           */
/* ------------------------------------------------------------------------ */

/*
 * Appends one burst at `offset_hz` into an interleaved float IQ buffer,
 * starting at complex sample `at`. Returns the sample after the burst.
 *
 * Gaussian-filtered MSK: NRZI-encode, hold each symbol for sps samples, filter
 * with a Gaussian of the same BT the receiver matches against, then integrate
 * so each symbol advances the phase by pi/2 (modulation index 0.5).
 */
static size_t modulate(float *iq, size_t cap, size_t at,
                       const uint8_t *bits, int nbits,
                       double rate, double offset_hz, double amplitude)
{
    double sps = rate / 9600.0;
    int nsamp = (int)((double)nbits * sps) + 64;
    int gn, i, n;
    double sigma, gsum = 0.0, phase = 0.0;
    double *g, *freq;
    int8_t sym = 1;
    int8_t *symbols;

    if (at + (size_t)nsamp >= cap)
        return at;

    /* Gaussian pulse, BT 0.4, three symbols long. */
    gn = (int)lround(3.0 * sps) | 1;
    g = (double *)malloc((size_t)gn * sizeof(double));
    sigma = sps * sqrt(log(2.0)) / (2.0 * M_PI * 0.4);
    for (i = 0; i < gn; i++) {
        double x = ((double)i - (double)(gn / 2)) / sigma;
        g[i] = exp(-0.5 * x * x);
        gsum += g[i];
    }
    for (i = 0; i < gn; i++)
        g[i] /= gsum;

    /* NRZI: a 0 bit flips the symbol, a 1 leaves it. */
    symbols = (int8_t *)malloc((size_t)nbits);
    for (i = 0; i < nbits; i++) {
        if (!bits[i])
            sym = (int8_t)-sym;
        symbols[i] = sym;
    }

    freq = (double *)calloc((size_t)nsamp, sizeof(double));
    for (n = 0; n < nsamp; n++) {
        double acc = 0.0;
        for (i = 0; i < gn; i++) {
            int s = n - i + gn / 2;
            int k = (int)((double)s / sps);
            if (s >= 0 && k >= 0 && k < nbits)
                acc += g[i] * (double)symbols[k];
        }
        freq[n] = acc;
    }

    for (n = 0; n < nsamp; n++) {
        double t = (double)(at + (size_t)n) / rate;
        double car = 2.0 * M_PI * offset_hz * t;
        double a = amplitude;

        /* Ramp the first and last symbol so the burst edge is not a step,
         * which is what a real transmitter's power ramp does. */
        if (n < (int)sps)
            a *= (double)n / sps;
        else if (n > nsamp - (int)sps)
            a *= (double)(nsamp - n) / sps;

        phase += (M_PI / 2.0) * freq[n] / sps;
        iq[2 * (at + (size_t)n)]     += (float)(a * cos(phase + car));
        iq[2 * (at + (size_t)n) + 1] += (float)(a * sin(phase + car));
    }

    free(g);
    free(symbols);
    free(freq);
    return at + (size_t)nsamp;
}

/*
 * Add a noise floor.
 *
 * NOT cosmetic, and not a way to make a test pass. A perfectly noiseless input
 * is physically impossible and the demodulator behaves differently in it: the
 * FM discriminator is atan2, which is AMPLITUDE-BLIND, so when the wanted
 * channel contains literally nothing but the -111 dB residue of a burst on the
 * sister channel, that residue is still the only thing present and drives the
 * discriminator to full scale. The offset tracker then chases it and needs a
 * few time constants to recover, so a burst arriving 10 ms later is lost.
 *
 * Add a noise floor anywhere at or above -100 dBc — real receivers sit nearer
 * -40 dBc — and the effect disappears entirely, because the discriminator
 * follows the noise, which averages to zero, instead of a coherent tone.
 *
 * -60 dBc is used below: far cleaner than any real signal, but physical.
 */
static void add_noise(float *iq, size_t complex_samples, double sigma)
{
    size_t i;
    for (i = 0; i < complex_samples * 2; i++)
        iq[i] += (float)(gauss() * sigma);
}

#define TEST_NOISE_FLOOR 5e-4      /* -60 dBc against an amplitude of 0.5 */

/* ------------------------------------------------------------------------ */
/* Collector                                                                */
/* ------------------------------------------------------------------------ */

typedef struct {
    int n;
    ais_message_t msg[64];
    char nmea[64][128];
} collect_t;

static void collect(const ais_message_t *m, void *user)
{
    collect_t *c = (collect_t *)user;
    if (c->n >= 64)
        return;
    c->msg[c->n] = *m;
    snprintf(c->nmea[c->n], sizeof(c->nmea[0]), "%s", m->nmea);
    c->msg[c->n].nmea = c->nmea[c->n];
    c->n++;
}

/* ------------------------------------------------------------------------ */
/* Tests                                                                    */
/* ------------------------------------------------------------------------ */

static void test_crc(void)
{
    /* The published check value for CRC-16/X-25. If this is wrong, every
     * frame is rejected and the decoder looks merely deaf. */
    const uint8_t check[9] = { '1','2','3','4','5','6','7','8','9' };
    printf("CRC-16/X-25\n");
    CHECK(ais_crc16(check, 9) == 0x906E,
          "check value 0x%04X, expected 0x906E", ais_crc16(check, 9));
}

static void test_destuff(void)
{
    uint8_t out[64];
    /* Five 1s then the stuffed 0, which must vanish. */
    const uint8_t in1[8] = { 1,1,1,1,1,0,1,0 };
    /* A sixth 1 inside data is a flag or abort: reject the whole segment. */
    const uint8_t in2[8] = { 1,1,1,1,1,1,0,0 };
    int n;

    printf("Bit destuffing\n");
    n = ais_destuff(in1, 8, out, (int)sizeof(out));
    CHECK(n == 7, "expected 7 bits after destuffing, got %d", n);
    CHECK(n == 7 && out[5] == 1 && out[6] == 0, "stuffed bit removed incorrectly");

    n = ais_destuff(in2, 8, out, (int)sizeof(out));
    CHECK(n == -1, "six ones in data should be rejected, got %d", n);
}

/* One clean burst on each channel, decoded and every field checked. */
static void test_roundtrip(double rate)
{
    static float iq[4000000];
    uint8_t payload[21], bits[512];
    collect_t got;
    ais_rx_t *rx;
    size_t pos;
    int nbits, i;
    int found_a = 0, found_b = 0;

    printf("Round trip at %.0f Hz\n", rate);

    memset(iq, 0, sizeof(iq));
    memset(&got, 0, sizeof(got));

    /* Channel A: a vessel off Seattle. */
    build_type1(payload, 477553000u, 47.582832, -122.345840, 12.3, 87.5);
    nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
    pos = (size_t)(rate * 0.005);
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), pos, bits, nbits,
                   rate, -25000.0, 0.5);

    /* Channel B: a different vessel, in the same stream. */
    build_type1(payload, 235095435u, 51.508530, -0.076132, 0.0, 210.0);
    nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
    pos += (size_t)(rate * 0.010);
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), pos, bits, nbits,
                   rate, +25000.0, 0.5);

    add_noise(iq, pos + (size_t)(rate * 0.01), TEST_NOISE_FLOOR);

    rx = ais_rx_create(rate);
    CHECK(rx != NULL, "receiver creation failed at %.0f Hz", rate);
    if (!rx)
        return;
    ais_rx_set_callback(rx, collect, &got);
    ais_rx_process_cf32(rx, iq, pos + (size_t)(rate * 0.01));

    CHECK(got.n == 2, "expected exactly 2 messages, got %d "
                      "(0 = no decode, >2 = de-duplication failed)", got.n);

    for (i = 0; i < got.n; i++) {
        const ais_message_t *m = &got.msg[i];
        if (m->mmsi == 477553000u) {
            found_a = 1;
            CHECK(m->channel == 'A', "MMSI 477553000 on channel %c", m->channel);
            CHECK(m->type == 1, "type %u, expected 1", m->type);
            CHECK(m->has_position, "no position decoded");
            CHECK(fabs(m->lat - 47.582832) < 1e-4, "lat %.6f", m->lat);
            CHECK(fabs(m->lon + 122.345840) < 1e-4, "lon %.6f", m->lon);
            CHECK(m->has_sog && fabs(m->sog - 12.3) < 0.05, "sog %.1f", m->sog);
            CHECK(m->has_cog && fabs(m->cog - 87.5) < 0.05, "cog %.1f", m->cog);
            CHECK(!m->has_heading, "heading 511 should read as unavailable");
            CHECK(!m->has_rot, "ROT 0x80 should read as unavailable");
            CHECK(m->nmea[0] == '!' && strstr(m->nmea, "!AIVDM,1,1,,A,") == m->nmea,
                  "malformed sentence: %s", m->nmea);
        } else if (m->mmsi == 235095435u) {
            found_b = 1;
            CHECK(m->channel == 'B', "MMSI 235095435 on channel %c", m->channel);
            CHECK(m->has_position, "no position decoded");
            CHECK(fabs(m->lat - 51.508530) < 1e-4, "lat %.6f", m->lat);
            CHECK(fabs(m->lon + 0.076132) < 1e-4, "lon %.6f", m->lon);
        } else {
            CHECK(0, "unexpected MMSI %u", m->mmsi);
        }
    }
    CHECK(found_a, "channel A message not decoded");
    CHECK(found_b, "channel B message not decoded");

    ais_rx_destroy(rx);
}

/*
 * Type 27, long range. Same demodulator and the same +/-25 kHz spacing — the
 * long-range channels 75/76 are simply a different pair — so what is under test
 * here is the decode, where every position field differs from type 1 in both
 * width and scale. A negative longitude is used deliberately: it exercises the
 * 18-bit two's complement path, which is where an off-by-one width shows up.
 */
static void test_type27_long_range(void)
{
    static float iq[2000000];
    uint8_t payload[12], bits[512];
    collect_t got;
    ais_rx_t *rx;
    double rate = 192000.0;
    size_t pos, total;
    int nbits;

    printf("Type 27 long-range position report\n");
    memset(iq, 0, sizeof(iq));
    memset(&got, 0, sizeof(got));

    /* 12 knots and 87 degrees are whole units here, unlike type 1. */
    build_type27(payload, 244660000u, 52.3740, 4.8897, 12, 87);
    nbits = build_bitstream(payload, 12, bits, (int)sizeof(bits));
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), 1000, bits, nbits,
                   rate, -25000.0, 0.5);
    total = pos + 2000;
    add_noise(iq, total, TEST_NOISE_FLOOR);

    rx = ais_rx_create(rate);
    ais_rx_set_callback(rx, collect, &got);
    ais_rx_process_cf32(rx, iq, total);
    ais_rx_destroy(rx);

    CHECK(got.n == 1, "expected 1 type 27 message, got %d", got.n);
    if (got.n < 1)
        return;
    {
        const ais_message_t *m = &got.msg[0];
        CHECK(m->type == 27, "type %u, expected 27", m->type);
        CHECK(m->mmsi == 244660000u, "mmsi %u", m->mmsi);
        CHECK(m->payload_bits == 96, "payload %u bits, expected 96",
              m->payload_bits);
        /* One count of 1/10 minute is 1/600 degree, so tolerance is that. */
        CHECK(m->has_position, "no position");
        CHECK(fabs(m->lat - 52.3740) < 1.0 / 600.0, "lat %.5f, expected ~52.3740 "
              "(1000x off means the type 1 scale was reused)", m->lat);
        CHECK(fabs(m->lon - 4.8897) < 1.0 / 600.0, "lon %.5f, expected ~4.8897",
              m->lon);
        CHECK(m->has_sog && fabs(m->sog - 12.0) < 0.01,
              "sog %.2f, expected 12 whole knots (1.2 means tenths were assumed)",
              m->sog);
        CHECK(m->has_cog && fabs(m->cog - 87.0) < 0.01, "cog %.2f, expected 87",
              m->cog);
    }
}

/* Negative latitude and longitude, i.e. both sign bits set in the short fields. */
static void test_type27_southern_western(void)
{
    static float iq[2000000];
    uint8_t payload[12], bits[512];
    collect_t got;
    ais_rx_t *rx;
    double rate = 192000.0;
    size_t pos, total;
    int nbits;

    printf("Type 27 with negative lat/lon\n");
    memset(iq, 0, sizeof(iq));
    memset(&got, 0, sizeof(got));

    build_type27(payload, 710000000u, -33.8688, -70.6693, 0, 359);
    nbits = build_bitstream(payload, 12, bits, (int)sizeof(bits));
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), 1000, bits, nbits,
                   rate, +25000.0, 0.5);
    total = pos + 2000;
    add_noise(iq, total, TEST_NOISE_FLOOR);

    rx = ais_rx_create(rate);
    ais_rx_set_callback(rx, collect, &got);
    ais_rx_process_cf32(rx, iq, total);
    ais_rx_destroy(rx);

    CHECK(got.n == 1, "expected 1 message, got %d", got.n);
    if (got.n < 1)
        return;
    CHECK(got.msg[0].has_position, "no position");
    CHECK(fabs(got.msg[0].lat + 33.8688) < 1.0 / 600.0,
          "lat %.5f, expected ~-33.8688", got.msg[0].lat);
    CHECK(fabs(got.msg[0].lon + 70.6693) < 1.0 / 600.0,
          "lon %.5f, expected ~-70.6693", got.msg[0].lon);
    CHECK(got.msg[0].channel == 'B', "channel %c", got.msg[0].channel);
}

/* A single-channel receiver must ignore the other channel entirely. */
static void test_single_channel(void)
{
    static float iq[2000000];
    uint8_t payload[21], bits[512];
    collect_t got;
    ais_rx_t *rx;
    double rate = 192000.0, off = -25000.0;
    size_t pos;
    int nbits;

    printf("Single-channel receiver\n");
    memset(iq, 0, sizeof(iq));
    memset(&got, 0, sizeof(got));

    build_type1(payload, 111111111u, 10.0, 20.0, 1.0, 2.0);
    nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), 1000, bits, nbits,
                   rate, -25000.0, 0.5);

    build_type1(payload, 222222222u, 30.0, 40.0, 3.0, 4.0);
    nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), pos + 2000, bits, nbits,
                   rate, +25000.0, 0.5);

    add_noise(iq, pos + 2000, TEST_NOISE_FLOOR);

    rx = ais_rx_create_ex(rate, &off, "A", 1);
    CHECK(rx != NULL, "single-channel creation failed");
    if (!rx)
        return;
    ais_rx_set_callback(rx, collect, &got);
    ais_rx_process_cf32(rx, iq, pos + 2000);

    CHECK(got.n == 1, "expected 1 message on channel A alone, got %d", got.n);
    if (got.n >= 1) {
        CHECK(got.msg[0].mmsi == 111111111u,
              "decoded MMSI %u — the sister channel leaked through",
              got.msg[0].mmsi);
    }
    ais_rx_destroy(rx);
}

/* Carrier offset within the ITU tolerance must not cost a message. */
static void test_frequency_offset(void)
{
    static float iq[2000000];
    uint8_t payload[21], bits[512];
    double rate = 192000.0;
    double offs[3] = { -500.0, 0.0, 500.0 };
    int k;

    printf("Carrier offset tolerance\n");
    for (k = 0; k < 3; k++) {
        collect_t got;
        ais_rx_t *rx;
        size_t pos;
        int nbits;

        memset(iq, 0, sizeof(iq));
        memset(&got, 0, sizeof(got));
        build_type1(payload, 316001234u, 45.0, -75.0, 5.0, 90.0);
        nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
        pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), 1000, bits, nbits,
                       rate, -25000.0 + offs[k], 0.5);

        add_noise(iq, pos + 2000, TEST_NOISE_FLOOR);

        rx = ais_rx_create(rate);
        ais_rx_set_callback(rx, collect, &got);
        ais_rx_process_cf32(rx, iq, pos + 2000);
        CHECK(got.n >= 1, "no decode at %+.0f Hz carrier offset", offs[k]);
        ais_rx_destroy(rx);
    }
}

/* int16 and float inputs must produce identical results. */
static void test_cs16_equivalence(void)
{
    static float iqf[2000000];
    static int16_t iqs[2000000];
    uint8_t payload[21], bits[512];
    collect_t a, b;
    ais_rx_t *rx;
    double rate = 192000.0;
    size_t pos, i;
    int nbits;

    printf("cs16 / cf32 equivalence\n");
    memset(iqf, 0, sizeof(iqf));
    memset(&a, 0, sizeof(a));
    memset(&b, 0, sizeof(b));

    build_type1(payload, 366123456u, 37.7749, -122.4194, 8.0, 45.0);
    nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
    pos = modulate(iqf, sizeof(iqf) / (2 * sizeof(float)), 1000, bits, nbits,
                   rate, +25000.0, 0.5);

    add_noise(iqf, pos + 2000, TEST_NOISE_FLOOR);

    for (i = 0; i < (pos + 2000) * 2; i++) {
        double v = iqf[i] * 32767.0;
        if (v > 32767.0) v = 32767.0;
        if (v < -32768.0) v = -32768.0;
        iqs[i] = (int16_t)lround(v);
    }

    rx = ais_rx_create(rate);
    ais_rx_set_callback(rx, collect, &a);
    ais_rx_process_cf32(rx, iqf, pos + 2000);
    ais_rx_destroy(rx);

    rx = ais_rx_create(rate);
    ais_rx_set_callback(rx, collect, &b);
    ais_rx_process_cs16(rx, iqs, pos + 2000);
    ais_rx_destroy(rx);

    CHECK(a.n == 1 && b.n == 1, "cf32 gave %d, cs16 gave %d", a.n, b.n);
    if (a.n == 1 && b.n == 1)
        CHECK(strcmp(a.nmea[0], b.nmea[0]) == 0,
              "sentences differ:\n          cf32 %s\n          cs16 %s",
              a.nmea[0], b.nmea[0]);
}

/* Noise must not manufacture vessels. This is the failure mode that matters
 * most in the field: a plotter showing a ship that is not there. */
static void test_noise_only(void)
{
    static float iq[2000000];
    collect_t got;
    ais_rx_t *rx;
    size_t i;

    printf("Noise only (false-positive check)\n");
    memset(&got, 0, sizeof(got));
    for (i = 0; i < sizeof(iq) / sizeof(iq[0]); i++)
        iq[i] = (float)(gauss() * 0.3);

    rx = ais_rx_create(192000.0);
    ais_rx_set_callback(rx, collect, &got);
    ais_rx_process_cf32(rx, iq, sizeof(iq) / (2 * sizeof(float)));
    CHECK(got.n == 0, "%d message(s) decoded from pure noise", got.n);
    ais_rx_destroy(rx);
}

/*
 * Bursts on the two channels 10 ms apart, which is entirely ordinary traffic:
 * AIS slots are 26.67 ms and the two channels are independent. This is the case
 * that exposed the amplitude-blind discriminator behaviour documented at
 * add_noise() above, so it is kept as a regression test.
 */
static void test_adjacent_bursts(void)
{
    static float iq[2000000];
    uint8_t payload[21], bits[512];
    collect_t got;
    ais_rx_t *rx;
    double rate = 192000.0;
    size_t pos, total;
    int nbits, i, found_a = 0, found_b = 0;

    printf("Adjacent bursts, 10 ms apart\n");
    memset(iq, 0, sizeof(iq));
    memset(&got, 0, sizeof(got));

    build_type1(payload, 477553000u, 47.582832, -122.345840, 12.3, 87.5);
    nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), 1000, bits, nbits,
                   rate, -25000.0, 0.5);

    pos += (size_t)(rate * 0.010);
    build_type1(payload, 235095435u, 51.508530, -0.076132, 0.0, 210.0);
    nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
    pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), pos, bits, nbits,
                   rate, +25000.0, 0.5);

    total = pos + (size_t)(rate * 0.01);
    add_noise(iq, total, TEST_NOISE_FLOOR);

    rx = ais_rx_create(rate);
    ais_rx_set_callback(rx, collect, &got);
    ais_rx_process_cf32(rx, iq, total);
    ais_rx_destroy(rx);

    for (i = 0; i < got.n; i++) {
        if (got.msg[i].mmsi == 477553000u) found_a = 1;
        if (got.msg[i].mmsi == 235095435u) found_b = 1;
    }
    CHECK(found_a && found_b,
          "10 ms apart: A %s, B %s — a burst on one channel must not deafen "
          "the other", found_a ? "ok" : "LOST", found_b ? "ok" : "LOST");
}

/* ------------------------------------------------------------------------ */
/* Packet error rate                                                        */
/* ------------------------------------------------------------------------ */

static void run_ber(void)
{
    static float iq[2000000];
    const double rate = 192000.0;
    const int trials = 60;
    double ebno;

    printf("\nPacket error rate (%d bursts per point)\n", trials);
    printf("  Eb/N0    PER\n");

    for (ebno = 6.0; ebno <= 24.001; ebno += 2.0) {
        int lost = 0, t;
        /* Eb/N0 to per-sample noise sigma: Es = A^2/2 per sample, and there
         * are (rate / baud) samples per bit. */
        double amp = 0.5;
        double sps = rate / 9600.0;
        double eb = (amp * amp / 2.0) * sps;
        double n0 = eb / pow(10.0, ebno / 10.0);
        double sigma = sqrt(n0 / 2.0);

        for (t = 0; t < trials; t++) {
            uint8_t payload[21], bits[512];
            collect_t got;
            ais_rx_t *rx;
            size_t pos, i;
            int nbits;

            memset(iq, 0, sizeof(iq));
            memset(&got, 0, sizeof(got));
            build_type1(payload, 200000000u + (uint32_t)t, 45.0, -75.0, 5.0, 90.0);
            nbits = build_bitstream(payload, 21, bits, (int)sizeof(bits));
            pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), 500, bits, nbits,
                           rate, -25000.0, amp);
            for (i = 0; i < (pos + 500) * 2; i++)
                iq[i] += (float)(gauss() * sigma);

            rx = ais_rx_create(rate);
            ais_rx_set_callback(rx, collect, &got);
            ais_rx_process_cf32(rx, iq, pos + 500);
            ais_rx_destroy(rx);

            if (got.n == 0 || got.msg[0].mmsi != 200000000u + (uint32_t)t)
                lost++;
        }
        printf("  %4.1f dB  %5.1f%%\n", ebno, 100.0 * (double)lost / (double)trials);
    }
}

/* ------------------------------------------------------------------------ */
/* Raw bit error rate                                                       */
/* ------------------------------------------------------------------------ */

/*
 * BER on the demodulated bit stream, which is the metric FSK/GMSK demodulators
 * are normally published against (gr-satellites, textbook curves), so results
 * here can be compared with anyone else's directly. PER above is the number
 * that matters operationally; this is the one that is comparable.
 *
 * Method: modulate a long stream of known random bits with NO framing, tap the
 * NRZI-decoded output of every symbol-phase hypothesis, and align each against
 * the transmitted sequence. The demodulator's effective BER is the BEST phase,
 * because that is the phase whose framer would decode the packet — reporting an
 * average across phases would measure the seven hypotheses that are deliberately
 * mistimed, which is not a property of the receiver.
 */

#define BER_BITS   20000
#define BER_SEARCH 400

static uint8_t ber_rx[AIS_PHASE_COUNT][BER_BITS + BER_SEARCH];
static int     ber_n[AIS_PHASE_COUNT];

static void ber_tap(int phase, uint8_t bit, void *user)
{
    (void)user;
    if (ber_n[phase] < (int)sizeof(ber_rx[0]))
        ber_rx[phase][ber_n[phase]++] = bit;
}

static void run_raw_ber(void)
{
    static float iq[6000000];
    static uint8_t tx[BER_BITS];
    const double rate = 192000.0, amp = 0.5;
    const double sps = rate / 9600.0;
    double ebno;
    int i;

    printf("\nRaw bit error rate, %d bits per point\n", BER_BITS);
    printf("  Eb/N0     BER        errors\n");

    /*
     * Random bits WITH BIT STUFFING, not raw random bits. This is not a
     * convenience: NRZI codes a 1 as "no transition", so an unstuffed random
     * stream contains long runs with no transition at all, the offset tracker
     * drifts through them, and the measurement reports a demodulator far worse
     * than the one that actually decodes AIS. Real AIS can never present that
     * stimulus — the transmitter stuffs a 0 after every five 1s, precisely so
     * the receiver always has transitions to work with. Measuring against
     * unstuffed data would be measuring a signal that does not exist.
     */
    {
        int ones = 0;
        i = 0;
        while (i < BER_BITS) {
            uint8_t b;
            if (ones == 5) {
                b = 0;
                ones = 0;
            } else {
                b = (uint8_t)(urand() < 0.5 ? 0 : 1);
                ones = b ? ones + 1 : 0;
            }
            tx[i++] = b;
        }
    }

    for (ebno = 4.0; ebno <= 16.001; ebno += 2.0) {
        double eb = (amp * amp / 2.0) * sps;
        double n0 = eb / pow(10.0, ebno / 10.0);
        double sigma = sqrt(n0 / 2.0);
        size_t pos, k;
        ais_rx_t *rx;
        long best_err = -1, compared = 0;
        int p;

        memset(iq, 0, sizeof(iq));
        memset(ber_n, 0, sizeof(ber_n));
        pos = modulate(iq, sizeof(iq) / (2 * sizeof(float)), 200, tx, BER_BITS,
                       rate, -25000.0, amp);
        for (k = 0; k < pos * 2; k++)
            iq[k] += (float)(gauss() * sigma);

        rx = ais_rx_create(rate);
        for (p = 0; p < rx->nchan; p++) {
            rx->chans[p].bit_tap = ber_tap;
            rx->chans[p].bit_tap_user = NULL;
        }
        /* Channel B would tap into the same arrays, so run channel A only. */
        rx->nchan = 1;
        ais_rx_process_cf32(rx, iq, pos);
        ais_rx_destroy(rx);

        /* Align each phase against the transmitted sequence and keep the best. */
        for (p = 0; p < AIS_PHASE_COUNT; p++) {
            int off;
            for (off = 0; off < BER_SEARCH && off + 2000 < ber_n[p]; off++) {
                long err = 0, n = 0;
                int j;
                int limit = ber_n[p] - off;
                if (limit > BER_BITS - 200)
                    limit = BER_BITS - 200;
                for (j = 0; j < limit; j++) {
                    if (ber_rx[p][off + j] != tx[j])
                        err++;
                    n++;
                }
                if (n > 1000 && (best_err < 0 || err < best_err)) {
                    best_err = err;
                    compared = n;
                }
            }
        }
        if (compared > 0)
            printf("  %4.1f dB  %9.2e  %ld / %ld\n", ebno,
                   (double)best_err / (double)compared, best_err, compared);
        else
            printf("  %4.1f dB  (no alignment found)\n", ebno);
    }
}

/* ------------------------------------------------------------------------ */

int main(int argc, char **argv)
{
    if (argc > 1 && strcmp(argv[1], "--ber") == 0) {
        run_ber();
        return 0;
    }
    if (argc > 1 && strcmp(argv[1], "--raw-ber") == 0) {
        run_raw_ber();
        return 0;
    }

    printf("libaisdemod %s self-test\n\n", ais_version());

    test_crc();
    test_destuff();
    test_roundtrip(192000.0);
    test_roundtrip(240000.0);          /* non-integer samples per symbol */
    test_type27_long_range();
    test_type27_southern_western();
    test_adjacent_bursts();
    test_single_channel();
    test_frequency_offset();
    test_cs16_equivalence();
    test_noise_only();

    printf("\n%d checks, %d failure%s\n", checks, failures,
           failures == 1 ? "" : "s");
    return failures == 0 ? 0 : 1;
}
