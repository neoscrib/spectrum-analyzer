/*
 * Frame to message: CRC check, field decode, AIVDM armouring.
 *
 * Copyright (c) 2026 Pieter Ibelings
 * SPDX-License-Identifier: MIT
 *
 * Field offsets are from ITU-R M.1371 (Table 45 for the class A position
 * report, and the corresponding tables for types 5, 18, 19 and 24).
 */

#include <stdio.h>
#include <string.h>

#include "internal.h"

/* ------------------------------------------------------------------------ */
/* Bit reader — MSB-first within the reassembled byte array                  */
/* ------------------------------------------------------------------------ */

typedef struct {
    const uint8_t *bytes;
    int n;
} bitreader_t;

static uint64_t br_uint(const bitreader_t *r, int start, int count)
{
    uint64_t v = 0;
    int i;

    for (i = 0; i < count; i++) {
        int b = start + i;
        int byte = b >> 3;
        uint8_t bit;
        if (byte >= r->n)
            return v << (count - i);
        bit = (uint8_t)((r->bytes[byte] >> (7 - (b & 7))) & 1);
        v = (v << 1) | bit;
    }
    return v;
}

static int64_t br_int(const bitreader_t *r, int start, int count)
{
    uint64_t raw = br_uint(r, start, count);
    uint64_t sign = (uint64_t)1 << (count - 1);
    return (raw & sign) ? (int64_t)raw - (int64_t)(sign << 1) : (int64_t)raw;
}

/* 6-bit ASCII text field, trailing '@' and spaces trimmed. */
static void br_text(const bitreader_t *r, int start, int bits, char *out, int cap)
{
    int i, o = 0;

    for (i = 0; i < bits && o < cap - 1; i += 6) {
        uint8_t c = (uint8_t)br_uint(r, start + i, 6);
        out[o++] = (char)(c < 32 ? c + 64 : c);
    }
    out[o] = '\0';
    while (o > 0 && (out[o - 1] == '@' || out[o - 1] == ' '))
        out[--o] = '\0';
}

/* ------------------------------------------------------------------------ */
/* AIVDM armouring                                                          */
/* ------------------------------------------------------------------------ */

/*
 * The interchange format every plotter and aggregator speaks. The payload is
 * packed six bits at a time then offset into printable ASCII; the trailing
 * digit counts the fill bits added to reach a multiple of six.
 *
 * Multi-sentence fragmentation is not implemented, and does not need to be: a
 * single AIS burst never approaches the 82-character NMEA limit at the lengths
 * decoded here.
 */
static void armour(const uint8_t *payload, int nbytes, int bit_count,
                   char channel, char *out, int cap)
{
    bitreader_t r;
    char body[AIS_NMEA_MAX];
    char arm[96];
    int consumed = 0, o = 0, i;
    unsigned sum = 0;

    r.bytes = payload;
    r.n = nbytes;

    while (consumed < bit_count && o < (int)sizeof(arm) - 1) {
        int take = bit_count - consumed;
        uint8_t v;
        unsigned c;
        if (take > 6)
            take = 6;
        v = (uint8_t)br_uint(&r, consumed, take);
        if (take < 6)
            v = (uint8_t)(v << (6 - take));     /* pad the final group */
        c = (unsigned)v + 48;
        if (c > 87)
            c += 8;                              /* skip the unprintable span */
        arm[o++] = (char)c;
        consumed += take;
    }
    arm[o] = '\0';

    snprintf(body, sizeof(body), "AIVDM,1,1,,%c,%s,%d",
             channel, arm, (6 - (bit_count % 6)) % 6);

    for (i = 0; body[i]; i++)
        sum ^= (unsigned char)body[i];

    snprintf(out, (size_t)cap, "!%s*%02X", body, sum & 0xFF);
}

/* ------------------------------------------------------------------------ */
/* Field decode                                                             */
/* ------------------------------------------------------------------------ */

/*
 * Latitude and longitude are 1/10000 minute, two's complement. The "not
 * available" sentinels (181 and 91 degrees) must be rejected explicitly or a
 * vessel list fills with ghost ships parked at the north pole.
 */
static void set_position(const bitreader_t *r, int lon_at, int lat_at,
                         ais_message_t *m)
{
    int64_t lon_raw = br_int(r, lon_at, 28);
    int64_t lat_raw = br_int(r, lat_at, 27);
    double lon, lat;
    int got_lon = 0, got_lat = 0;

    if (lon_raw != 0x6791AC0) {
        lon = (double)lon_raw / 600000.0;
        if (lon >= -180.0 && lon <= 180.0) {
            m->lon = lon;
            got_lon = 1;
        }
    }
    if (lat_raw != 0x3412140) {
        lat = (double)lat_raw / 600000.0;
        if (lat >= -90.0 && lat <= 90.0) {
            m->lat = lat;
            got_lat = 1;
        }
    }
    m->has_position = (got_lon && got_lat);
}

static void decode_position_a(const bitreader_t *r, int nbits, ais_message_t *m)
{
    uint64_t sog, cog, hdg;
    int64_t rot;

    if (nbits < 168)
        return;

    m->nav_status = (int)br_uint(r, 38, 4);

    rot = br_int(r, 42, 8);
    if (rot != -128) {                       /* -128 means not available */
        /* Encoded as 4.733 * sqrt(deg/min), sign preserving. */
        double s = (double)rot / 4.733;
        m->rot = (s < 0 ? -1.0 : 1.0) * s * s;
        m->has_rot = 1;
    }

    sog = br_uint(r, 50, 10);
    if (sog != 1023) {
        m->sog = (double)sog / 10.0;
        m->has_sog = 1;
    }

    set_position(r, 61, 89, m);

    cog = br_uint(r, 116, 12);
    if (cog != 3600) {
        m->cog = (double)cog / 10.0;
        m->has_cog = 1;
    }
    hdg = br_uint(r, 128, 9);
    if (hdg != 511) {
        m->heading = (int)hdg;
        m->has_heading = 1;
    }
}

static void decode_position_b(const bitreader_t *r, int nbits, ais_message_t *m)
{
    uint64_t sog, cog, hdg;

    if (nbits < 168)
        return;

    sog = br_uint(r, 46, 10);
    if (sog != 1023) {
        m->sog = (double)sog / 10.0;
        m->has_sog = 1;
    }

    set_position(r, 57, 85, m);

    cog = br_uint(r, 112, 12);
    if (cog != 3600) {
        m->cog = (double)cog / 10.0;
        m->has_cog = 1;
    }
    hdg = br_uint(r, 124, 9);
    if (hdg != 511) {
        m->heading = (int)hdg;
        m->has_heading = 1;
    }

    if (m->type == 19 && nbits >= 312) {
        br_text(r, 143, 120, m->name, (int)sizeof(m->name));
        m->ship_type = (int)br_uint(r, 263, 8);
    }
}

static void decode_static_voyage(const bitreader_t *r, int nbits, ais_message_t *m)
{
    if (nbits < 424)
        return;
    br_text(r, 70, 42, m->callsign, (int)sizeof(m->callsign));
    br_text(r, 112, 120, m->name, (int)sizeof(m->name));
    m->ship_type = (int)br_uint(r, 232, 8);
    br_text(r, 302, 120, m->destination, (int)sizeof(m->destination));
}

/*
 * Type 27 — position report for long-range applications, sent on channels
 * 75/76 (156.775 / 156.825 MHz) and intended to be heard from orbit. 96 bits.
 *
 * EVERY POSITION FIELD DIFFERS FROM TYPE 1, AND SILENTLY. The payload is
 * deliberately coarse so it survives a satellite link:
 *
 *          type 1                       type 27
 *   lon    28 bits, 1/10000 min         18 bits, 1/10 min
 *   lat    27 bits, 1/10000 min         17 bits, 1/10 min
 *   SOG    10 bits, tenths of a knot     6 bits, WHOLE knots
 *   COG    12 bits, tenths of a degree   9 bits, WHOLE degrees
 *
 * So this cannot call set_position(): the widths differ AND the scale is 600,
 * not 600000. Reusing it puts every vessel 1000x too close to 0,0 — a tidy
 * cluster in the Gulf of Guinea that reads like a demodulator fault and is
 * not one. Same trap on speed: a 12-knot ship would report 1.2 knots.
 *
 * Resolution is ~185 m rather than ~0.2 m. That is the standard's choice, but
 * worth knowing before comparing a type 27 fix against a type 1 from the same
 * vessel.
 *
 * Layout from ITU-R M.1371, tabulated in ITU-R Report M.2169.
 */
static void decode_long_range(const bitreader_t *r, int nbits, ais_message_t *m)
{
    int64_t lon_raw, lat_raw;
    uint64_t sog, cog;

    if (nbits < 96)
        return;

    m->nav_status = (int)br_uint(r, 40, 4);

    /* 1/10 minute = 1/600 degree. The not-available sentinels are the usual
     * 181 and 91 degrees expressed in those units. */
    lon_raw = br_int(r, 44, 18);
    lat_raw = br_int(r, 62, 17);
    if (lon_raw != 108600) {
        double lon = (double)lon_raw / 600.0;
        if (lon >= -180.0 && lon <= 180.0) {
            m->lon = lon;
            m->has_position = 1;
        }
    }
    if (lat_raw != 54600) {
        double lat = (double)lat_raw / 600.0;
        if (lat >= -90.0 && lat <= 90.0) {
            m->lat = lat;
        } else {
            m->has_position = 0;
        }
    } else {
        m->has_position = 0;
    }

    sog = br_uint(r, 79, 6);
    if (sog != 63) {
        m->sog = (double)sog;
        m->has_sog = 1;
    }
    cog = br_uint(r, 85, 9);
    if (cog != 511) {
        m->cog = (double)cog;
        m->has_cog = 1;
    }
}

static void decode_static_short(const bitreader_t *r, int nbits, ais_message_t *m)
{
    /* Part A carries the name; part B carries the type and call sign. */
    uint64_t part = br_uint(r, 38, 2);

    if (part == 0 && nbits >= 160) {
        br_text(r, 40, 120, m->name, (int)sizeof(m->name));
    } else if (part == 1 && nbits >= 168) {
        m->ship_type = (int)br_uint(r, 40, 8);
        br_text(r, 90, 42, m->callsign, (int)sizeof(m->callsign));
    }
}

/* ------------------------------------------------------------------------ */

int ais_frame_decode(const uint8_t *bits, int nbits, char channel,
                     ais_message_t *out, uint8_t *payload_buf, int payload_cap,
                     char *nmea_buf, int nmea_cap)
{
    bitreader_t r;
    int nbytes, payload_count, bit_len, i;
    uint16_t received;
    uint64_t type;

    /* Whole bytes only, and enough for a payload plus the 16-bit FCS. */
    if (nbits < 40 || (nbits % 8) != 0)
        return 0;

    nbytes = nbits / 8;
    if (nbytes > payload_cap)
        return 0;

    /* Bits arrive LSB-first within each byte. */
    memset(payload_buf, 0, (size_t)nbytes);
    for (i = 0; i < nbits; i++) {
        if (bits[i])
            payload_buf[i >> 3] |= (uint8_t)(1 << (i & 7));
    }

    payload_count = nbytes - 2;
    if (payload_count <= 0)
        return 0;

    received = (uint16_t)(payload_buf[payload_count] |
                          ((uint16_t)payload_buf[payload_count + 1] << 8));
    if (ais_crc16(payload_buf, payload_count) != received)
        return 0;

    bit_len = payload_count * 8;
    if (bit_len < 38)                     /* type + repeat + MMSI */
        return 0;

    r.bytes = payload_buf;
    r.n = payload_count;

    type = br_uint(&r, 0, 6);
    if (type < 1 || type > 27)
        return 0;

    memset(out, 0, sizeof(*out));
    out->channel = channel;
    out->type = (uint8_t)type;
    out->repeat_indicator = (uint8_t)br_uint(&r, 6, 2);
    out->mmsi = (uint32_t)br_uint(&r, 8, 30);
    out->payload = payload_buf;
    out->payload_bits = (uint16_t)bit_len;
    out->nav_status = -1;
    out->ship_type = -1;

    armour(payload_buf, payload_count, bit_len, channel, nmea_buf, nmea_cap);
    out->nmea = nmea_buf;

    switch (type) {
    case 1: case 2: case 3:
        decode_position_a(&r, bit_len, out);
        break;
    case 18: case 19:
        decode_position_b(&r, bit_len, out);
        break;
    case 5:
        decode_static_voyage(&r, bit_len, out);
        break;
    case 24:
        decode_static_short(&r, bit_len, out);
        break;
    case 27:
        decode_long_range(&r, bit_len, out);
        break;
    default:
        break;                            /* still forwarded as AIVDM */
    }
    return 1;
}
