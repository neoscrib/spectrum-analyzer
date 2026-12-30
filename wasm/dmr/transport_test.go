package main

import (
	"bytes"
	"encoding/hex"
	"strings"
	"testing"

	"github.com/USA-RedDragon/dmrgo/v2/ip"
)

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
