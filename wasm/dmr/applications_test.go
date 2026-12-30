package main

import (
	"math"
	"testing"

	"github.com/USA-RedDragon/dmrgo/v2/ip"
	"github.com/USA-RedDragon/dmrgo/v2/lip"
)

func near(got, want float64) bool { return math.Abs(got-want) < 0.00001 }
func TestExternalLocations(t *testing.T) {
	// Independent published records in OK-DMR/ok-dmrlib tests at e2d33d9.
	h := &Header{SAP: 4}
	a := classify(h, 4001, fromHex("071A22042468ACE0341F4DBC778051118ECD8D118AD47B00636C0006"))
	v := a.Position
	if v == nil || !near(v.Lat, 12.345345) || !near(v.Lon, 24.668866) || v.UTC != "2003-06-30T07:30:00Z" || !near(*v.Speed, 0.04688) {
		t.Fatal(a, v)
	}
	a = classify(h, 3003, fromHex("08a0020032000000010a2110dd0000413138333634383236313031354e343731382e383035314530313835342e34333837302e313132310b03"))
	v = a.Position
	if v == nil || !near(v.Lat, 47.31341833) || !near(v.Lon, 18.90731167) || v.Heading == nil || *v.Heading != 121 {
		t.Fatal(a, v)
	}
	a = classify(h, 3003, fromHex("08a002003200000003002337fb0000410000000000000000000000004e353030332e383737314530313432362e353330320000000000007003"))
	if a.Position == nil || a.Position.Speed != nil || a.Position.Heading != nil || a.Position.UTC != "" {
		t.Fatal(a, a.Position)
	}
}
func TestRecognition(t *testing.T) {
	h := &Header{SAP: 4}
	// An ARS registration with three empty LV fields also parses as TMS
	// with an empty address and a two-byte UTF-16LE body.
	for _, tc := range []struct {
		p    []byte
		port ip.Port
		want string
	}{
		{[]byte{0, 4, 0, 0, 0, 0}, 321, "ambiguous"},
		{report(0), 321, "probable"},
		{[]byte{1, 2, 3}, 4001, "unknown"},
		{[]byte{1, 2, 3}, 4005, "unknown"},
		{[]byte{1, 2, 3}, 4007, "unknown"},
		{rmc(2), 123, "confirmed"},
	} {
		a := classify(h, tc.port, tc.p)
		if a.Confidence != tc.want || tc.want != "confirmed" && a.Position != nil {
			t.Fatal(tc, a)
		}
	}
	for _, p := range [][]byte{hd(1), rmc(2)} {
		p[10] ^= 1
		if a := classify(h, 3003, p); a.Position != nil || a.Confidence != "unknown" {
			t.Fatal(a)
		}
	}
	l := lip.LongReport{Location: lip.Location{Shape: lip.ShapePointAltitude, Latitude: -32.45, Longitude: -96.1, Altitude: 401}}
	p, _, err := l.Encode(nil)
	check(err)
	a := classify(h, ip.PortLocation, p)
	if a.Position == nil || !near(a.Position.Lat, -32.45) || !near(a.Position.Lon, -96.1) || *a.Position.Altitude != 200 {
		t.Fatal(a)
	}
}
