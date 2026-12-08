/*
 * HDLC framing, bit destuffing and CRC-16/X-25.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 *
 * LINK LAYER, in receive order:
 *
 *   ramp-up | preamble 24 bits (0101...) | flag 0x7E | data | CRC-16 | flag
 *
 *   NRZI      a 0 bit is a transition, a 1 bit is no transition. Handled in
 *             demod.c; it also makes the whole receiver immune to polarity
 *             inversion, so swapped I/Q costs nothing.
 *   Stuffing  the transmitter inserts a 0 after five consecutive 1s so data
 *             can never emulate a flag. The receiver drops it.
 *   Bytes     transmitted LSB-first, so the bit stream is reassembled
 *             least-significant-bit-first within each byte.
 *   CRC       CRC-16/X-25: poly 0x1021 reflected (0x8408), init 0xFFFF,
 *             reflected in and out, final XOR 0xFFFF, sent LSB-first.
 *
 * Framing is flag-driven rather than preamble-correlated. HDLC sync needs no
 * threshold to tune, so there is no sensitivity knob to get wrong, and a burst
 * whose ramp-up or training sequence was clipped still decodes as long as its
 * opening flag survived.
 */

#include <string.h>

#include "internal.h"

/*
 * Computed bitwise rather than from a table. A table would need lazy
 * initialisation, which would need a thread guard for a library whose whole
 * appeal is being simple to drop in — and this runs only when a flag pair has
 * already been found, which is rare. The table would save nothing measurable.
 */
uint16_t ais_crc16(const uint8_t *bytes, int n)
{
    uint16_t crc = 0xFFFF;
    int i, b;

    for (i = 0; i < n; i++) {
        crc ^= (uint16_t)bytes[i];
        for (b = 0; b < 8; b++)
            crc = (crc & 1) ? (uint16_t)((crc >> 1) ^ 0x8408) : (uint16_t)(crc >> 1);
    }
    return (uint16_t)(crc ^ 0xFFFF);
}

int ais_destuff(const uint8_t *in, int n, uint8_t *out, int out_cap)
{
    int i = 0, o = 0, ones = 0;

    while (i < n) {
        uint8_t b = in[i];
        if (o >= out_cap)
            return -1;
        out[o++] = b;
        ones = (b == 1) ? ones + 1 : 0;
        i++;
        if (ones == 5) {
            if (i < n) {
                /* A sixth 1 inside data is a flag or an abort, so this segment
                 * was never a well-formed frame. */
                if (in[i] != 0)
                    return -1;
                i++;
            }
            ones = 0;
        }
    }
    return o;
}

void ais_framer_init(ais_framer_t *f, ais_frame_cb cb, void *user)
{
    memset(f, 0, sizeof(*f));
    f->cb = cb;
    f->user = user;
}

void ais_framer_reset(ais_framer_t *f)
{
    f->shift = 0;
    f->n = 0;
    f->in_frame = 0;
}

/*
 * Flag detection and destuffing are deliberately kept SEPARATE passes.
 *
 * Doing them together does not work, and fails in a way that looks like a dead
 * decoder rather than a bug: a flag contains six consecutive 1s, so an
 * incremental destuffer sees the fifth, arms itself for the stuffed 0 that must
 * follow in data, receives a 1 instead, and tears the frame down — one bit
 * before the flag detector would have fired. Every frame dies on its own
 * closing flag and nothing is ever emitted.
 *
 * So: buffer the raw stream between flags (stuffing is exactly what guarantees
 * data cannot emulate a flag, which is what makes this safe), then destuff the
 * completed segment in one pass where the rule is unambiguous.
 */
void ais_framer_push(ais_framer_t *f, uint8_t bit)
{
    uint8_t b = (uint8_t)(bit & 1);

    f->shift = (uint16_t)(((f->shift << 1) | b) & 0xFF);

    if (f->n < AIS_MAX_RAW_BITS)
        f->raw[f->n++] = b;

    if (f->shift == 0x7E) {
        if (f->in_frame) {
            int n = f->n - 8;        /* raw now ends with all 8 flag bits */
            if (n >= AIS_MIN_FRAME_BITS) {
                uint8_t bits[AIS_MAX_RAW_BITS];
                int len = ais_destuff(f->raw, n, bits, (int)sizeof(bits));
                if (len > 0 && f->cb)
                    f->cb(bits, len, f->user);
            }
        }
        f->n = 0;                    /* a flag both closes and opens */
        f->in_frame = 1;
        return;
    }

    if (!f->in_frame) {
        /* Keep only enough history for the shift register to find a flag. */
        if (f->n > 8) {
            memmove(f->raw, f->raw + (f->n - 8), 8);
            f->n = 8;
        }
        return;
    }
    if (f->n >= AIS_MAX_RAW_BITS) {
        f->n = 0;
        f->in_frame = 0;
    }
}
