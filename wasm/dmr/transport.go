package main

import (
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"net/netip"

	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/ip"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/pdu"
)

type Transport struct {
	Kind                        string
	ID                          *uint16 `json:",omitempty"`
	Source, Destination         string  `json:",omitempty"`
	Protocol                    *uint8  `json:",omitempty"`
	SourcePort, DestinationPort *uint16 `json:",omitempty"`
	Compression, Integrity      string  `json:",omitempty"`
}
type fragmentKey struct {
	src, dst           uint32
	slot, cc, protocol uint8
	id                 uint16
	addresses          [8]byte
}
type piece struct {
	start int
	bytes []byte
}
type assembly struct {
	at     float64
	header []byte
	parts  []piece
	total  int
}
type network map[fragmentKey]*assembly

func (n network) expire(at float64) {
	for k, a := range n {
		if at-a.at >= 30 {
			delete(n, k)
		}
	}
}

var be = binary.BigEndian

func checksum(b []byte) uint16 {
	var sum uint32
	for len(b) > 1 {
		sum += uint32(be.Uint16(b))
		b = b[2:]
	}
	if len(b) != 0 {
		sum += uint32(b[0]) << 8
	}
	for sum > 65535 {
		sum = sum&65535 + sum>>16
	}
	return ^uint16(sum)
}
func (r *Receiver) joinIP(e *Event, p []byte, offset int, more bool) []byte {
	if r.net == nil {
		r.net = network{}
	}
	n := r.net
	n.expire(e.At)
	key := fragmentKey{e.Header.Source, e.Header.Destination, e.Slot, *e.Color, p[9], be.Uint16(p[4:]), [8]byte(p[12:20])}
	fail := func() []byte {
		delete(n, key)
		e.Reason = "Invalid, overlapping or excessive IPv4 fragments"
		return nil
	}
	if e.Slot == 0 || p[0] != 0x45 || p[6]&0x40 != 0 {
		return fail()
	}
	body := p[20:]
	end := offset + len(body)
	if end > 65515 || len(body) == 0 || more && len(body)%8 != 0 {
		return fail()
	}
	a := n[key]
	if a == nil {
		if len(n) >= 32 {
			return fail()
		}
		a = &assembly{at: e.At}
		n[key] = a
	}
	if len(a.parts) >= 128 || a.total != 0 && (!more || end > a.total) {
		return fail()
	}
	for _, x := range a.parts {
		if offset < x.start+len(x.bytes) && end > x.start || !more && x.start+len(x.bytes) > end {
			return fail()
		}
	}
	if offset == 0 {
		a.header = append([]byte{}, p[:20]...)
	}
	if !more {
		a.total = end
	}
	a.parts = append(a.parts, piece{offset, append([]byte{}, body...)})
	size := 0
	for _, x := range a.parts {
		size += len(x.bytes)
	}
	if size != a.total || len(a.header) == 0 {
		e.State = "IP fragment"
		e.Reason = "Waiting for contiguous IPv4 data (30 s limit)"
		return nil
	}
	delete(n, key)
	out := make([]byte, 20+size)
	copy(out, a.header)
	for _, x := range a.parts {
		copy(out[20+x.start:], x.bytes)
	}
	be.PutUint16(out[2:], uint16(len(out)))
	clear(out[6:8])
	clear(out[10:12])
	be.PutUint16(out[10:], checksum(out[:20]))
	e.Reason = "Reassembled IPv4 fragments"
	return out
}
func (r *Receiver) inspect(e *Event, p []byte) {
	h := e.Header
	sap := enums.SAP(h.SAP)
	if h.UDT != nil && *h.UDT == uint8(enums.UDTNMEA) && len(p) > 0 && p[0]&0x80 != 0 {
		e.PayloadBytes = nil
		e.State = "protected"
		e.Reason = "UDT NMEA encryption indicator"
		return
	}
	if h.UDT != nil || sap == enums.SAPShortData {
		if r.options.Classify {
			e.App = classify(h, 0, p)
		}
		return
	}
	if sap != enums.SAPUDPIPHeaderCompression && sap != enums.SAPIPBasedPacketData {
		e.Reason = "Unsupported SAP"
		return
	}
	t := &Transport{Kind: "IPv4"}
	e.Transport = t
	var d ip.Datagram
	var err error
	if sap == enums.SAPUDPIPHeaderCompression {
		t.Kind = "Compressed UDP/IPv4"
		if len(p) < 5 {
			e.Reason = "Truncated compressed header"
			return
		}
		var buf [9]byte
		copy(buf[:], p)
		c := pdu.DecodeUDPIPv4CompressedHeader(buf)
		t.Compression = fmt.Sprintf("SAID %d · DAID %d · SPID %d · DPID %d", c.SAID, c.DAID, c.SPID, c.DPID)
		if c.HeaderCompressionOpcode != 0 || len(p) < c.Octets() {
			e.Reason = "Unsupported or truncated compressed header"
			return
		}
		d, err = ip.Decode(sap, p)
		if err != nil || d.SourcePort == 0 || d.DestinationPort == 0 {
			e.Reason = "Unknown or unavailable compressed UDP port"
			return
		}
		t.ID = ptr(d.ID)
		t.Protocol = ptr(uint8(17))
		net, group := r.options.Network, r.options.GroupNetwork
		if d.SAID > 1 || d.DAID > 2 || net < 1 || net > 222 || d.DAID == 2 && (group < 224 || group > 239) {
			e.Reason = "Network mapping unavailable · no IP export"
		} else {
			dest := net + int(d.DAID)
			if d.DAID == 2 {
				dest = group
			}
			d.Source = ip.RadioAddress(uint8(net+int(d.SAID)), h.Source)
			d.Destination = ip.RadioAddress(uint8(dest), h.Destination)
			// ETSI TS 102 361-3 §7.2.2.8 specifies 64 on decompression.
			d.TTL = 64
			raw, err := ip.AppendIPv4(nil, &d)
			if err != nil {
				e.Reason = err.Error()
				return
			}
			e.IP = hex.EncodeToString(raw)
			t.Integrity = "Reconstructed from configured networks · checksums computed"
		}
	} else {
		if len(p) < 20 || p[0]>>4 != 4 {
			e.Reason = "Invalid IPv4 header"
			return
		}
		hl := int(p[0]&15) * 4
		if hl < 20 || hl > len(p) || int(be.Uint16(p[2:])) != len(p) || checksum(p[:hl]) != 0 || p[6]&128 != 0 {
			e.Reason = "Invalid IPv4 length, flags or checksum"
			return
		}
		t.ID = ptr(be.Uint16(p[4:]))
		t.Protocol = ptr(p[9])
		t.Source = netip.AddrFrom4([4]byte(p[12:16])).String()
		t.Destination = netip.AddrFrom4([4]byte(p[16:20])).String()
		t.Integrity = "IPv4 checksum valid"
		flags := be.Uint16(p[6:])
		if flags&0x3fff != 0 {
			p = r.joinIP(e, p, int(flags&8191)*8, flags&8192 != 0)
			if p == nil {
				return
			}
		}
		if *t.Protocol == 50 {
			e.State = "protected"
			e.PayloadBytes = nil
			e.Reason = "IPsec ESP"
			return
		}
		if *t.Protocol != 17 {
			e.IP = hex.EncodeToString(p)
			e.Reason = "IPv4 · unsupported transport"
			return
		}
		t.Kind = "IPv4 / UDP"
		if len(p) < hl+8 || int(be.Uint16(p[hl+4:])) != len(p)-hl {
			t.Integrity += " · UDP length invalid"
			e.Reason = "Invalid UDP length"
			return
		}
		d, err = ip.Decode(sap, p)
		if err != nil {
			t.Integrity += " · UDP validation failed"
			e.Reason = err.Error()
			return
		}
		if be.Uint16(p[hl+6:]) != 0 {
			t.Integrity += " · UDP checksum valid"
		} else {
			t.Integrity += " · UDP checksum absent"
		}
		e.IP = hex.EncodeToString(p)
	}
	if e.IP != "" {
		t.Source = netip.AddrFrom4(d.Source).String()
		t.Destination = netip.AddrFrom4(d.Destination).String()
	}
	t.SourcePort = ptr(uint16(d.SourcePort))
	t.DestinationPort = ptr(uint16(d.DestinationPort))
	if r.options.Classify {
		e.App = classify(h, d.DestinationPort, d.Payload)
	}
}
