"""Opt-in authentic public SDRangel IQ fixture. Standard library only.

The 600 MB source is not redistributed with Spectrum. Converts its first minute
from signed-24-in-32 LE to CS16, without resampling or altering message bits.
"""
from pathlib import Path
from urllib.request import Request, urlopen
import array, datetime, hashlib, json, os, struct, sys, zipfile, zlib

root=Path('artifacts/ais');root.mkdir(parents=True,exist_ok=True)
archive=root/'sdrangel-ais.zip'
url='https://www.sdrangel.org/iq/ais.zip'
digest='c042d77c49cdf396ae047b0d28245a7669215e19504bb6320458cb40204c2347'
if not archive.exists():
    temporary=archive.with_suffix('.part')
    print('Downloading public SDRangel AIS IQ (~600 MB)',flush=True)
    try:
        with urlopen(Request(url,headers={'User-Agent':'Spectrum-AIS-fixture/1.0'}),timeout=60) as source, temporary.open('wb') as out:
            while block:=source.read(1024*1024):out.write(block)
        os.replace(temporary,archive)
    finally:temporary.unlink(missing_ok=True)
with archive.open('rb') as source:
    h=hashlib.file_digest(source,'sha256').hexdigest()
if h!=digest:raise ValueError('SDRangel archive checksum mismatch')
with zipfile.ZipFile(archive) as z:
    name=z.namelist()[0]
    with z.open(name) as source:
        header=source.read(32)
        rate,center,timestamp,bits,_,crc=struct.unpack('<IQQIII',header)
        assert zlib.crc32(header[:28])==crc
        assert (rate,center,bits)==(250000,162000000,24)
        remaining=rate*60*8
        with (root/'sdrangel-ais.cs16').open('wb') as out:
            while remaining:
                block=source.read(min(65536*8,remaining))
                if not block:raise ValueError('Truncated IQ recording')
                samples=array.array('i');samples.frombytes(block)
                assert samples.itemsize==4
                if sys.byteorder!='little':samples.byteswap()
                converted=array.array('h',(max(-32768,min(32767,v>>8)) for v in samples))
                if sys.byteorder!='little':converted.byteswap()
                out.write(converted.tobytes());remaining-=len(block)
        while source.read(8*1024*1024):pass # Validate the complete ZIP entry CRC.
meta={'global':{'core:datatype':'ci16_le','core:sample_rate':rate,'core:description':'First 60 s of SDRangel public AIS recording; signed-24 IQ converted to signed-16 without resampling','spectrum:original':url,'spectrum:archive_sha256':digest,'spectrum:original_dataset':name},'captures':[{'core:sample_start':0,'core:frequency':center,'core:datetime':datetime.datetime.fromtimestamp(timestamp,datetime.timezone.utc).isoformat().replace('+00:00','Z')}]}
(root/'sdrangel-ais.sigmf-meta').write_text(json.dumps(meta,indent=2)+'\n')
print('Verified authentic 60 s CS16 fixture, 250 kSPS, 162 MHz; SigMF metadata saved.')
