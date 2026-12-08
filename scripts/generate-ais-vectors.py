"""Independent message encoder/reference fields; requires pyais==3.3.1.

The application never imports pyais. Generated vectors are small, versioned,
synthetic protocol examples; RF modulation is performed separately.
"""
import json
from pathlib import Path
import pyais
from pyais import messages

assert pyais.__version__ == '3.3.1'
common=dict(mmsi=367001001,lon=-92.1,lat=46.8,speed=12.3,course=95.4,heading=96,second=23,accuracy=True,raim=True)
cases=[]
def add(label,cls,channel='A',**kwargs):
    m=cls.create(**kwargs);data,bitlen=m.to_bytes()
    cases.append(dict(name=label,channel=channel,hex=data.hex().upper(),bits=len(data)*8,encodedBits=bitlen,expected=m.asdict()))
for typ in [1,2,3]:add(f'class-a-{typ}',getattr(messages,f'MessageType{typ}'),**common,msg_type=typ,status=0,turn=4.5)
add('static-voyage',messages.MessageType5,mmsi=367001001,imo=9321483,callsign='WDC1234',shipname='SPECTRUM TEST SHIP',ship_type=70,to_bow=80,to_stern=20,to_port=7,to_starboard=8,epfd=1,month=12,day=15,hour=14,minute=30,draught=7.2,destination='DULUTH',dte=False)
for typ in [18,19]:add(f'class-b-{typ}',getattr(messages,f'MessageType{typ}'),channel='B',**{**common,'mmsi':367001002,'lon':-92.13,'lat':46.81},shipname='SPECTRUM CLASS B',ship_type=37,to_bow=8,to_stern=3,to_port=2,to_starboard=2,epfd=1)
add('static-a',messages.MessageType24PartA,channel='B',mmsi=367001002,shipname='SPECTRUM CLASS B')
add('static-b',messages.MessageType24PartB,channel='B',mmsi=367001002,partno=1,ship_type=37,vendorid='ABC',model=3,serial=12345,callsign='WXY9876',to_bow=8,to_stern=3,to_port=2,to_starboard=2)
add('base-station',messages.MessageType4,mmsi=366999001,year=2026,month=12,day=7,hour=12,minute=34,second=56,lat=46.79,lon=-92.08,accuracy=True,raim=True,epfd=1)
add('sar-aircraft',messages.MessageType9,channel='B',mmsi=111366001,lat=46.82,lon=-92.09,speed=120,course=180,alt=500,second=24,accuracy=True,raim=True)
add('navigation-aid',messages.MessageType21,mmsi=993660001,aid_type=9,name='TEST NAVIGATION AID ',name_ext='EXTENDED',lat=46.805,lon=-92.105,second=20,virtual_aid=True,accuracy=True,raim=True)
add('long-range',messages.MessageType27,channel='B',mmsi=367001001,lat=-33.86,lon=151.21,speed=12,course=200,status=0,raim=True,accuracy=True,gnss=False)
add('unavailable-position',messages.MessageType1,**{**common,'mmsi':367001003,'lon':181,'lat':91,'speed':102.3,'course':360,'heading':511,'second':60},turn=-128,status=15)
add('navigation-sentinels',messages.MessageType1,**{**common,'speed':102.2,'heading':511,'second':63},turn=127,status=15)
add('static-unavailable',messages.MessageType5,mmsi=367001003,callsign='',shipname='',ship_type=0,to_bow=0,to_stern=0,to_port=0,to_starboard=0,month=0,day=0,hour=24,minute=60,draught=0,destination='')
add('safety-text',messages.MessageType14,mmsi=367001001,text='TEST MESSAGE ONLY')
add('addressed-safety',messages.MessageType12,mmsi=367001001,dest_mmsi=367001002,text='TEST ONLY',seqno=2,retransmit=False)
add('binary-broadcast',messages.MessageType8,mmsi=367001001,dac=1,fid=11,data=b'\x01\x02\x03\xff')
add('binary-addressed',messages.MessageType6,mmsi=367001001,dest_mmsi=367001002,seqno=1,dac=1,fid=0,data=b'\xab\xcd')
add('utc-response',messages.MessageType11,mmsi=366999001,year=2026,month=12,day=7,hour=12,minute=34,second=56,lat=46.79,lon=-92.08)
add('invalid-coordinate',messages.MessageType1,**{**common,'lat':92,'lon':182})
Path('src/ais/vectors.json').write_text(json.dumps(dict(generator='pyais 3.3.1',vectors=cases),indent=2,default=lambda x:x.hex() if isinstance(x,bytes) else int(x))+'\n')
print(f'Wrote {len(cases)} independently encoded AIS vectors')
