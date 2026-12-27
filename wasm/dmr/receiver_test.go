package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"math"
	"math/rand/v2"
	"strings"
	"testing"

	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/ip"
	"github.com/USA-RedDragon/dmrgo/v2/layer2"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/pdu"
	"github.com/USA-RedDragon/dmrgo/v2/lip"
	"github.com/USA-RedDragon/dmrgo/v2/trunk"
)

func fromHex(v string) []byte { return must(hex.DecodeString(v)) }
func run(r *Receiver, frames []layer2.RawBurst) Event {
	for i, f := range frames {
		b := burst(f, 2*i)
		r.consume(&b)
	}
	return r.events[len(r.events)-1]
}
func newRx() *Receiver { return must(New(Options{Classify: true})) }
func TestChains(t *testing.T) {
	p := udpPacket(25, 4001, report(0))
	for _, tc := range []struct {
		last int
		src  uint32
		ok   bool
	}{{9, 25, true}, {10, 25, false}, {9, 26, false}} {
		r := newRx()
		first := air(header(25, 4, 0), p[:20], enums.DataTypeRate12)
		second := air(header(tc.src, 4, tc.last), p[20:], enums.DataTypeRate34)
		a := run(r, append(first, second...))
		if (a.App != nil) != tc.ok || tc.ok && (a.IP != hex.EncodeToString(p) || a.App.Protocol != "LRRP") || r.events[len(first)-1].State != "fragment" {
			t.Fatalf("%+v %+v", tc, r.events)
		}
	}
}
func TestIntegrity(t *testing.T) {
	f := lipPacket(0, false)
	f[0][0] ^= 4
	r := newRx()
	if e := run(r, f); e.App == nil || r.events[0].Errors == 0 {
		t.Fatal(r.events)
	}
	for i := 0; i < 10; i++ {
		f[0][i] ^= 255
	}
	if e := run(newRx(), f); e.App != nil {
		t.Fatal("bad FEC accepted")
	}
	// Swap an intact, FEC-correct block with a different payload. Block
	// coding is valid but the packet-level CRC no longer matches.
	for _, fsn := range []int{-1, 8} {
		f1 := air(header(1, 4, fsn), udpPacket(1, 4001, report(0)), enums.DataTypeRate12)
		f2 := air(header(2, 4, fsn), udpPacket(2, 4001, report(2)), enums.DataTypeRate12)
		f1[1] = f2[1]
		e := run(newRx(), f1)
		if e.IP != "" || e.App != nil || e.State == "verified" {
			t.Fatalf("bad CRC accepted %+v", e)
		}
	}
	r = newRx()
	_ = run(r, lipPacket(1, false)[:1])
	r.expire(1, false)
	if e := r.events[len(r.events)-1]; e.State != "incomplete" {
		t.Fatal(e)
	}
	f = lipPacket(1, false)
	r = newRx()
	b := burst(f[0], 0)
	r.consume(&b)
	b = burst(f[1], 1)
	r.consume(&b)
	if r.events[1].State != "orphan" {
		t.Fatal("slots crossed", r.events)
	}
}
func TestShortData(t *testing.T) {
	// dmrgo v2/layer2/packet/anytone_dd_test.go, published AnyTone vector A.
	e := run(newRx(), []layer2.RawBurst{
		layer2.RawBurst(fromHex("2d3f2c9b4cede80590e93d855dad5d7f77fd757e68a4acb660a1474cd7dfbcbd11")),
		layer2.RawBurst(fromHex("2d2f2222223762b2722222285e1d5d7f77fd7577d6df2f22222e76e27222222659")),
	})
	if e.State != "verified" || e.Header.SAP != uint8(enums.SAPShortData) || e.PayloadBytes == nil || *e.PayloadBytes != 6 || e.App.Confidence != "unknown" {
		t.Fatalf("%+v", e)
	}
	var h pdu.DataHeader
	check(h.SetStatusPrecoded(pdu.StatusPrecodedHeader{SAP: enums.SAPShortData, LLIDSource: 21, LLIDDestination: 22, StatusPrecoded: 44}))
	e = run(newRx(), []layer2.RawBurst{must(layer2.BuildBurst(&h, 3, layer2.SyncSourceBS))})
	if e.State != "verified" || e.Header.Detail != "Status 44" {
		t.Fatal(e)
	}
}
func TestProtected(t *testing.T) {
	r := newRx()
	_ = run(r, append(lipPacket(0, true), lipPacket(1, false)...))
	if r.events[0].State != "protected" || r.events[1].App != nil || r.events[3].App == nil {
		t.Fatal(r.events)
	}
	var h pdu.DataHeader
	check(h.SetUDT(pdu.UDTHeader{SAP: 0, LLIDDestination: 99, LLIDSource: 24, UDTFormat: enums.UDTNMEA, Opcode: pdu.UDTOpcodeOutboundHeader}))
	for _, encrypted := range []bool{false, true} {
		v := trunk.NMEAShort{Encrypted: encrypted, Fix: true, LatDegrees: 34, LatMinutes: 30, LonDegrees: 151, East: true, Speed: 127}
		wire := must(v.Encode())
		e := run(newRx(), air(h, wire[:], enums.DataTypeRate12))
		if encrypted {
			if e.State != "privacy" || e.App != nil || e.PayloadBytes != nil {
				t.Fatal(e)
			}
		} else if e.App == nil || e.App.Position == nil || e.App.Position.Lat != -34.5 || e.App.Position.Speed != nil || e.App.Position.UTC != "" {
			t.Fatal(e)
		}
	}
	if e := run(must(New(Options{})), lipPacket(1, false)); e.State != "verified" || e.App != nil {
		t.Fatal(e)
	}
}
func inspect(r *Receiver, sap uint8, p []byte) Event {
	e := Event{Header: &Header{SAP: sap, Source: 1001, Destination: 99}, Slot: 1, Color: ptr(uint8(3)), State: "verified"}
	r.inspect(&e, p)
	return e
}
func TestTransport(t *testing.T) {
	r := newRx()
	p := udpPacket(1001, 4001, report(0))
	good := inspect(r, 4, p)
	if good.IP != hex.EncodeToString(p) || good.App.Protocol != "LRRP" || *good.Transport.SourcePort != 4001 || good.Transport.Source != "12.0.3.233" {
		t.Fatal(good)
	}
	for _, i := range []int{0, 2, 10, 20, 24, len(p) - 1} {
		pp := bytes.Clone(p)
		pp[i] ^= 1
		if e := inspect(r, 4, pp); e.IP != "" || e.App != nil || e.Reason == "" {
			t.Fatal(i, e)
		}
	}
	p[9] = 50
	seal(p)
	if e := inspect(r, 4, p); e.State != "protected" || e.IP != "" || e.App != nil {
		t.Fatal(e)
	}
	if e := inspect(r, 9, p); e.Transport != nil || e.App != nil {
		t.Fatal(e)
	}
}
func TestCompressed(t *testing.T) {
	for _, port := range []ip.Port{ip.PortLocation, 4001} {
		p := must(ip.AppendCompressed(nil, &ip.Datagram{SourcePort: port, DestinationPort: port, ID: 1001, Payload: report(0)}))
		e := inspect(newRx(), 3, p)
		if e.IP != "" || e.Transport.Source != "" || *e.Transport.DestinationPort != uint16(port) {
			t.Fatal(e)
		}
		for i := 0; i < len(p)-len(report(0)); i++ {
			if short := inspect(newRx(), 3, p[:i]); short.IP != "" || short.App != nil {
				t.Fatal(short)
			}
		}
		r := newRx()
		r.options.Network = 12
		e = inspect(r, 3, p)
		if e.IP != hex.EncodeToString(udpPacket(1001, port, report(0))) {
			t.Fatal(e)
		}
		p[2] = 0xf0
		if bad := inspect(r, 3, p); bad.IP != "" {
			t.Fatal(bad)
		}
	}
}
func seal(b []byte) {
	be.PutUint16(b[2:], uint16(len(b)))
	clear(b[10:12])
	be.PutUint16(b[10:], checksum(b[:20]))
}
func TestIPFragments(t *testing.T) {
	p := udpPacket(1001, 4001, report(0))
	start := bytes.Clone(p[:36])
	start[6] = 32
	seal(start)
	end := append(bytes.Clone(p[:20]), p[36:]...)
	end[7] = 2
	seal(end)
	for _, seq := range [][][]byte{{start, end}, {end, start}} {
		r := newRx()
		if e := inspect(r, 4, seq[0]); e.State != "IP fragment" || e.IP != "" {
			t.Fatal(e)
		}
		if e := inspect(r, 4, seq[1]); e.IP != hex.EncodeToString(p) || e.App == nil {
			t.Fatal(e)
		}
	}
	r := newRx()
	inspect(r, 4, start)
	if e := inspect(r, 4, start); e.IP != "" || !strings.Contains(e.Reason, "overlap") {
		t.Fatal(e)
	}
	for i := 0; i < 1000; i++ {
		be.PutUint16(start[4:], uint16(i))
		seal(start)
		inspect(r, 4, start)
	}
	if len(r.net) != 32 {
		t.Fatal(len(r.net))
	}
	r.expire(31, false)
	if len(r.net) != 0 {
		t.Fatal(len(r.net))
	}
}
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
func TestMalformed(t *testing.T) {
	rng := rand.New(rand.NewPCG(1, 2))
	r := newRx()
	for i := 0; i < 5000; i++ {
		p := make([]byte, rng.IntN(96))
		for j := range p {
			p[j] = byte(rng.Uint32())
		}
		for _, sap := range []uint8{3, 4, 10} {
			e := inspect(r, sap, p)
			if _, err := json.Marshal(e); err != nil {
				t.Fatal(err)
			}
		}
		for _, m := range applications {
			a := classify(&Header{SAP: 4}, m.port, p)
			if _, err := json.Marshal(a); err != nil {
				t.Fatal(err)
			}
		}
	}
}

func TestDataIndications(t *testing.T) {
	pi := must(layer2.BuildBurst(&pdu.PIHeader{Destination: 99}, 3, layer2.SyncSourceBS))
	for _, tc := range []struct {
		frames        []layer2.RawBurst
		state, reason string
	}{
		{lipPacket(1, true), "protected", "UDT Protect Flag (PF)"},
		{air(header(25, enums.SAPProprietaryPacketData, -1), report(1), enums.DataTypeRate12), "unsupported", "Proprietary packet data SAP"},
		{append([]layer2.RawBurst{pi}, lipPacket(1, false)...), "privacy", "Privacy Indicator (PI) header"},
	} {
		r := newRx()
		run(r, append(tc.frames, lipPacket(2, false)...))
		for _, e := range r.events[:len(tc.frames)] {
			if e.State != tc.state || !strings.Contains(e.Reason, tc.reason) || e.App != nil || e.IP != "" || e.PayloadBytes != nil {
				t.Fatalf("expected %s, got %+v", tc.reason, e)
			}
		}
		if r.events[len(r.events)-1].App == nil {
			t.Fatal("stale suppression after packet")
		}
	}
}
