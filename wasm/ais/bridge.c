// Spectrum receive-only AIS adapter. Common bounded CIC decimation, input
// normalization and observation timestamps follow the existing SDR worker path.
#include "internal.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_BLOCK 65536
#define QUEUE 128
typedef struct {
    ais_rx_t *rx;
    double rate, center, re, im, step_re, step_im;
    int decimation, phase, format, pos[3];
    double ring[3][256][2], sum[3][2];
    float baseband[MAX_BLOCK*2];
    uint64_t next, origin, samples, gaps, drops, crc[2], framing[2];
    uint64_t hash[32], hash_at[32]; char hash_channel[32]; int head;
    double offset[2];
    char messages[QUEUE][1024], output[QUEUE*1024+8], stats[4096];
    int count, started;
} Receiver;
static uint64_t hash_bytes(const uint8_t *b,int n) {
    uint64_t h=1469598103934665603ULL;
    for(int i=0;i<n;i++) h=(h^b[i])*1099511628211ULL;
    return h;
}
void spectrum_ais_frame(ais_rx_t *rx,ais_chan_t *c,const uint8_t *bits,int nbits) {
    Receiver *r=rx->user; int ch=c->label=='B';
    if(nbits<56 || nbits%8 || nbits>AIS_MAX_RAW_BITS) {r->framing[ch]++;return;}
    uint8_t bytes[AIS_MAX_RAW_BITS/8]; memset(bytes,0,sizeof(bytes));
    for(int i=0;i<nbits;i++) bytes[i/8]|=(bits[i]&1)<<(i%8);
    int n=nbits/8, payload=n-2;
    uint16_t received=bytes[payload]|(bytes[payload+1]<<8);
    if(ais_crc16(bytes,payload)!=received) {r->crc[ch]++;return;}
    uint64_t at=r->origin+(c->sample_pos+1)*r->decimation-1;
    uint64_t hash=hash_bytes(bytes,n);
    // Merge only adjacent symbol-phase hypotheses, not legitimate repeats.
    for(int i=0;i<32;i++) if(r->hash[i]==hash && r->hash_channel[i]==c->label && at>=r->hash_at[i] && at-r->hash_at[i]<(uint64_t)(r->rate*0.0005)) return;
    int slot=r->head++%32; r->hash[slot]=hash;r->hash_at[slot]=at;r->hash_channel[slot]=c->label;
    rx->messages++;c->messages++;
    r->offset[ch]=c->dc*c->working_rate/(2*M_PI);
    if(r->count>=QUEUE) {r->drops++;return;}
    char hex[2*sizeof(bytes)+1];
    for(int i=0;i<n;i++) sprintf(hex+2*i,"%02X",bytes[i]);
    snprintf(r->messages[r->count++],1024,
      "{\"channel\":\"%c\",\"sample\":%llu,\"seconds\":%.9f,\"bits\":%d,\"hex\":\"%.*s\",\"fcsHex\":\"%s\",\"fcsValid\":true,\"frequencyOffsetHz\":%.3f,\"signalDbfs\":%.2f}",
      c->label,(unsigned long long)at,at/r->rate,payload*8,payload*2,hex,hex+payload*2,r->offset[ch],10*log10(fmax(c->power,1e-20)));
}
Receiver *ais_init(double rate,double center,int format,int mask) {
    if(!isfinite(rate)||rate<(mask==3?96000:48000)||rate>20000000||!isfinite(center)||format<0||format>2||mask<1||mask>3||((mask&1)&&fabs(161975000-center)+12500>rate/2)||((mask&2)&&fabs(162025000-center)+12500>rate/2)) return NULL;
    Receiver *r=calloc(1,sizeof(Receiver)); if(!r)return NULL;
    r->rate=rate;r->center=center;r->format=format;r->re=1;
    r->decimation=(int)(rate/192000);if(r->decimation<1)r->decimation=1;
    double phase=-2*M_PI*(162000000-center)/rate;
    r->step_re=cos(phase);r->step_im=sin(phase);
    double offsets[2];char labels[2];int channels=0;
    if(mask&1){offsets[channels]=-25000;labels[channels++]='A';}
    if(mask&2){offsets[channels]=25000;labels[channels++]='B';}
    r->rx=ais_rx_create_ex(rate/r->decimation,offsets,labels,channels);
    if(!r->rx){free(r);return NULL;}r->rx->user=r;return r;
}
void ais_free(Receiver *r) {if(r){ais_rx_destroy(r->rx);free(r);}}
int ais_process(Receiver *r,const uint8_t *data,int bytes,double first) {
    int stride=2<<r->format;
    if(bytes<0||bytes%stride||bytes>MAX_BLOCK*stride||!isfinite(first)||first<0||floor(first)!=first||first>9007199254740991.)return 0;
    uint64_t start=(uint64_t)first;
    if(!r->started||start!=r->next) {
        if(r->started)r->gaps++;
        ais_rx_reset(r->rx);r->rx->sample_pos=0;
        memset(r->ring,0,sizeof(r->ring));memset(r->sum,0,sizeof(r->sum));memset(r->pos,0,sizeof(r->pos));
        memset(r->hash,0,sizeof(r->hash));r->phase=0;r->origin=start;r->re=1;r->im=0;
    }
    int out=0;
    for(int n=0;n<bytes/stride;n++) {
        const uint8_t *p=data+n*stride;double i,q;
        if(r->format==0){i=(p[0]-127.5)/128.;q=(p[1]-127.5)/128.;}
        else if(r->format==1){int16_t v[2];memcpy(v,p,4);i=v[0]/32768.;q=v[1]/32768.;}
        else{float v[2];memcpy(v,p,8);i=v[0];q=v[1];if(!isfinite(i)||!isfinite(q)||fabs(i)>1e6||fabs(q)>1e6)return 0;}
        if(r->center!=162000000.) {
            double a=i*r->re-q*r->im;q=i*r->im+q*r->re;i=a;
            a=r->re*r->step_re-r->im*r->step_im;r->im=r->im*r->step_re+r->re*r->step_im;r->re=a;
            if(((start+n)&4095)==4095){double v=hypot(r->re,r->im);r->re/=v;r->im/=v;}
        }
        // Three bounded moving averages are exactly a CIC3 response. Unlike
        // floating integrators these cannot accumulate long-running DC error.
        if(r->decimation>1) for(int stage=0;stage<3;stage++) {
            int pos=r->pos[stage];
            r->sum[stage][0]+=i-r->ring[stage][pos][0];r->sum[stage][1]+=q-r->ring[stage][pos][1];
            r->ring[stage][pos][0]=i;r->ring[stage][pos][1]=q;
            if(++r->pos[stage]==r->decimation)r->pos[stage]=0;
            i=r->sum[stage][0]/r->decimation;q=r->sum[stage][1]/r->decimation;
        }
        if(++r->phase==r->decimation){r->phase=0;r->baseband[2*out]=i;r->baseband[2*out+1]=q;out++;}
    }
    ais_rx_process_cf32(r->rx,r->baseband,out);
    r->next=start+bytes/stride;r->samples+=bytes/stride;r->started=1;return 1;
}
const char *ais_take(Receiver *r) {
    char *p=r->output;*p++='[';
    for(int i=0;i<r->count;i++){if(i)*p++=',';size_t n=strlen(r->messages[i]);memcpy(p,r->messages[i],n);p+=n;}
    *p++=']';*p=0;r->count=0;return r->output;
}
const char *ais_stats(Receiver *r) {
    char *p=r->stats;
    p+=sprintf(p,"{\"samples\":%llu,\"discontinuities\":%llu,\"dropped\":%llu,\"decimation\":%d,\"channels\":[",(unsigned long long)r->samples,(unsigned long long)r->gaps,(unsigned long long)r->drops,r->decimation);
    for(int index=0;index<r->rx->nchan;index++) {
        ais_chan_t *c=&r->rx->chans[index];int ch=c->label=='B';uint64_t flags=0,pre=0,stuff=0,framing=r->framing[ch];
        for(int k=0;k<AIS_PHASE_COUNT*3;k++){ais_framer_t *f=&c->framers[k];flags+=f->flags;pre+=f->preambles;stuff+=f->stuffing_failures;framing+=f->framing_failures;}
        p+=sprintf(p,"%s{\"channel\":\"%c\",\"valid\":%llu,\"rejectedFcs\":%llu,\"preambles\":%llu,\"flags\":%llu,\"stuffingFailures\":%llu,\"framingFailures\":%llu,\"frequencyOffsetHz\":%s",index?",":"",c->label,(unsigned long long)c->messages,(unsigned long long)r->crc[ch],(unsigned long long)pre,(unsigned long long)flags,(unsigned long long)stuff,(unsigned long long)framing,c->messages?"":"null}");
        if(c->messages)p+=sprintf(p,"%.3f}",r->offset[ch]);
    }
    sprintf(p,"]}");return r->stats;
}
