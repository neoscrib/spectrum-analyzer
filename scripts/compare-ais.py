"""Independent parser/black-box comparison; requires pyais==3.3.1.

Run check-ais.mjs with AIS_CAPTURE before this script. AIS-catcher JSON is
optional (instructions in docs/ais.md); it must use the same CS16 file.
"""
import collections, json
from pathlib import Path
from pyais import decode
from pyais.stream import IterMessages

root=Path('artifacts/ais')
def compare(name):
    ours=json.loads((root/f'{name}-decoded.json').read_text()) if name=='generated' else json.loads((root/'parsed-real.json').read_text())
    filename='generated.nmea' if name=='generated' else 'exported-real.nmea'
    independent=list(IterMessages((root/filename).read_bytes().splitlines()))
    assert len(independent)==len(ours)
    for raw,m in zip(independent,ours):
        expected=raw.decode().asdict()
        assert m['type']==expected['msg_type']
        assert m['mmsi']==str(expected['mmsi']).zfill(9)
        d=m['data']
        if d.get('position'):
            assert abs(d['position']['lat']-expected['lat'])<0.00002
            assert abs(d['position']['lon']-expected['lon'])<0.00002
        for key,source in [('name','shipname'),('callsign','callsign'),('destination','destination')]:
            if key in d and source in expected:assert (d[key] or '')==expected[source].strip()
        for key,source in [('sog','speed'),('cog','course'),('heading','heading')]:
            if d.get(key) is not None and source in expected:assert abs(d[key]-expected[source])<0.11
    return len(ours)
report={'pyaisGeneratedMessages':compare('generated')}
if (root/'catcher-generated.jsonl').exists():
    generated_reference=[json.loads(line) for line in (root/'catcher-generated.jsonl').read_text().splitlines() if line.strip()]
    assert len(generated_reference)==12
    report['catcherGeneratedFrames']=len(generated_reference)
if (root/'parsed-real.json').exists():report['pyaisRecordedMessages']=compare('real')
if (root/'catcher-real.jsonl').exists():
    reference=[json.loads(line) for line in (root/'catcher-real.jsonl').read_text().splitlines() if line.strip()]
    ours=json.loads((root/'decoded-real.json').read_text())
    def payload(sentences):
        bits=''
        for line in sentences:
            for c in line.split(',')[5]:
                v=ord(c)-48
                if v>40:v-=8
                bits+=format(v,'06b')
        fill=int(sentences[-1].split(',')[6].split('*')[0])
        if fill:bits=bits[:-fill]
        return hex(int(bits,2))[2:].upper().zfill((len(bits)+3)//4)
    a={(m['channel'],m['hex']) for m in ours}
    b={(m['channel'],payload(m['nmea'])) for m in reference}
    assert len(a&b)/len(a)>.98
    report.update(ourRecordedFrames=len(ours),catcherRecordedFrames=len(reference),ourDistinctPayloads=len(a),catcherDistinctPayloads=len(b),identicalDistinctPayloads=len(a&b),ourUniqueMmsis=len({decode(*m['nmea']).mmsi for m in reference if (m['channel'],payload(m['nmea'])) in a}),referenceUniqueMmsis=len({decode(*m['nmea']).mmsi for m in reference}))
(root/'independent-comparison.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
