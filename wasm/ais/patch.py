"""Generate an instrumented build from pinned, unchanged MIT source.

The application handles FCS/raw frames itself instead of the library's limited
message/NMEA formatter. DSP, phase sampling and HDLC remain upstream algorithms.
"""
from pathlib import Path
import shutil, sys
source = Path('wasm/ais/vendor/libaisdemod')
dest = Path(sys.argv[1])
shutil.copytree(source, dest, dirs_exist_ok=True)
p = dest/'src/internal.h'
s = p.read_text().replace('uint16_t     shift;', 'uint64_t flags, preambles, stuffing_failures, framing_failures;\n    uint32_t training;\n    uint16_t     shift;')
s = s.replace('char        label;', 'uint64_t sample_pos;\n    float power;\n    double nco_re, nco_im, step_re, step_im;\n    char        label;')
p.write_text(s)
p = dest/'src/internal.h'
s=p.read_text()
for array in ['prev_bit', 'have_prev', 'framers']:
    s=s.replace(f'{array}[AIS_PHASE_COUNT]',f'{array}[AIS_PHASE_COUNT * 3]')
p.write_text(s)
p = dest/'src/frame.c'
s=p.read_text().replace('f->shift = (uint16_t)', '''f->training = ((f->training << 1) | b) & 0xffffff;
    if (f->training == 0x555555 || f->training == 0xaaaaaa) f->preambles++;
    f->shift = (uint16_t)''')
s=s.replace('if (f->shift == 0x7E) {', 'if (f->shift == 0x7E) {\n        f->flags++;')
s=s.replace('if (len > 0 && f->cb)', 'if (len < 0) f->stuffing_failures++;\n                if (len > 0 && f->cb)')
s=s.replace('if (f->n >= AIS_MAX_RAW_BITS) {', 'if (f->n >= AIS_MAX_RAW_BITS) {\n        f->framing_failures++;')
s=s.replace('f->shift = 0;', 'f->shift = 0; f->training = 0;')
p.write_text(s)
p = dest/'src/demod.c'
s=p.read_text().replace('c->nco_step = -2.0 * M_PI * offset_hz / in_rate;', '''c->nco_step = -2.0 * M_PI * offset_hz / in_rate;
    c->nco_re = 1; c->nco_im = 0;
    c->step_re = cos(c->nco_step); c->step_im = sin(c->nco_step);''')
s=s.replace('c->nco_phase = 0.0;', 'c->nco_phase = 0.0; c->nco_re = 1; c->nco_im = 0; c->power = 0;')
start=s.index('        si = (float)cos(c->nco_phase);')
end=s.index('\n        ri = iq[2 * n];', start)
s=s[:start]+'''        c->sample_pos = c->rx->sample_pos + n;
        si = (float)c->nco_re; sq = (float)c->nco_im;
        double next_re = c->nco_re*c->step_re - c->nco_im*c->step_im;
        c->nco_im = c->nco_im*c->step_re + c->nco_re*c->step_im;
        c->nco_re = next_re;
        if ((c->sample_pos & 4095) == 4095) {
            double magnitude = hypot(c->nco_re,c->nco_im);
            c->nco_re /= magnitude; c->nco_im /= magnitude;
        }
''' +s[end:]
s=s.replace('/* FM discriminator: arg(z * conj(z_prev)). */', 'c->power += 0.002f*(ci*ci+cq*cq-c->power);\n        /* FM discriminator: arg(z * conj(z_prev)). */')
s=s.replace('    return 1;\n}', '''    for (k = AIS_PHASE_COUNT; k < AIS_PHASE_COUNT*3; k++)
        ais_framer_init(&c->framers[k],chan_on_frame,c);
    return 1;
}''',1)
start=s.index('        /* Every symbol phase, in parallel. */')
s=s[:start]+'''        /* Eight timing phases with three residual frequency hypotheses.
         * The discriminator's slow AFC is complemented by +/-1000 Hz slicers
         * so receiver error need not settle within a 24-bit training sequence.
         * Only FCS-valid output wins; adjacent hypotheses are de-duplicated. */
        for (k = 0; k < AIS_PHASE_COUNT; k++) {
            c->phase_acc[k] -= 1.0;
            if (c->phase_acc[k] > 0) continue;
            c->phase_acc[k] += c->sps;
            for (int h = 0; h < 3; h++) {
                int index = h*AIS_PHASE_COUNT+k;
                float bias = (h == 1 ? -1000.f : h == 2 ? 1000.f : 0.f)*2.f*M_PI/c->working_rate;
                uint8_t bit = m >= bias;
                if(c->have_prev[index]) {
                    uint8_t nrz = bit == c->prev_bit[index];
                    if(c->bit_tap && h == 0) c->bit_tap(k,nrz,c->bit_tap_user);
                    ais_framer_push(&c->framers[index],nrz);
                } else c->have_prev[index] = 1;
                c->prev_bit[index] = bit;
            }
        }
    }
}
'''
s=s.replace('    c->mf_pos = 0;\n', '''    c->mf_pos = 0;
    for (k = AIS_PHASE_COUNT; k < AIS_PHASE_COUNT*3; k++) {
        c->have_prev[k] = 0; c->prev_bit[k] = 0;
        ais_framer_reset(&c->framers[k]);
    }
''',1)
p.write_text(s)
p = dest/'src/rx.c'
s=p.read_text().replace('sample_rate_hz < ais_rx_min_sample_rate()', 'sample_rate_hz < (channel_count == 1 ? 48000.0 : ais_rx_min_sample_rate())')
start=s.index('static int is_duplicate(')
end=s.index('/* ------------------------------------------------------------------------ */\n/* Sample input',start)
s=s[:start]+'''extern void spectrum_ais_frame(ais_rx_t *, ais_chan_t *, const uint8_t *, int);
void ais_rx_on_frame(ais_rx_t *rx, ais_chan_t *c, const uint8_t *bits, int nbits) {
    spectrum_ais_frame(rx,c,bits,nbits);
}

''' +s[end:]
p.write_text(s)
