package main

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"testing"

	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/hytera/hdap"
	"github.com/USA-RedDragon/dmrgo/v2/ip"
	"github.com/USA-RedDragon/dmrgo/v2/layer2"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/packet"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/pdu"
	"github.com/USA-RedDragon/dmrgo/v2/mototrbo/ars"
	"github.com/USA-RedDragon/dmrgo/v2/mototrbo/lrrp"
	"github.com/USA-RedDragon/dmrgo/v2/mototrbo/tms"
	"github.com/USA-RedDragon/dmrgo/v2/rf"
	"github.com/USA-RedDragon/dmrgo/v2/trunk"
)

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}
func check(err error) {
	if err != nil {
		panic(err)
	}
}
func air(h pdu.DataHeader, p []byte, rate enums.DataType) []layer2.RawBurst {
	pkt := must(packet.NewPacket(h, p, rate))
	return must(packet.Bursts(&pkt, 3, layer2.SyncSourceBS))
}
func header(src uint32, sap enums.SAP, fsn int) pdu.DataHeader {
	var h pdu.DataHeader
	if fsn >= 0 {
		check(h.SetConfirmed(pdu.ConfirmedDataHeader{SAP: sap, LLIDDestination: 99, LLIDSource: src, FullMessageFlag: true, FragmentSequenceNumber: uint8(fsn), ResponseRequested: true}))
	} else {
		check(h.SetUnconfirmed(pdu.UnconfirmedDataHeader{SAP: sap, LLIDDestination: 99, LLIDSource: src, FullMessageFlag: true}))
	}
	return h
}
func udpPacket(src uint32, port ip.Port, p []byte) []byte {
	return must(ip.AppendIPv4(nil, &ip.Datagram{Source: ip.RadioAddress(12, src), Destination: ip.RadioAddress(12, 99), SourcePort: port, DestinationPort: port, Payload: p, ID: uint16(src)}))
}
func report(step int) []byte {
	m := lrrp.Message{Document: lrrp.DocumentTriggeredReport}
	m.Report.HasCircle2D = true
	m.Report.Circle2D = lrrp.Circle2D{Latitude: 44.978 + float64(step)*0.0002, Longitude: -93.268, Radius: 8}
	m.Report.HasDirection = true
	m.Report.Direction = 0
	m.Report.HasSpeedWhole = true
	m.Report.SpeedWhole = 12
	return must(m.AppendBinary(nil))
}
func hd(step int) []byte {
	v := hdap.LPReport{Radio: [4]byte{12, 0, 4, 0}, GPS: hdap.GPSData{Status: 'A', LatitudeDegrees: 44, LatitudeMinutes: 58, LatitudeFraction: 3000, LongitudeDegrees: 93, LongitudeMinutes: 16, LongitudeFraction: uint16(3500 + step*20), NorthSouth: 'N', EastWest: 'W', Direction: 270, Speed: [3]byte{'3', '.', '5'}}}
	msg := hdap.Message{Header: hdap.Header{Service: hdap.ServiceLP}, Opcode: hdap.LPConditionReport, Payload: must(v.AppendBinary(nil)), End: 3}
	msg.Seal()
	return must(msg.AppendBinary(nil))
}
func rmc(step int) []byte {
	v := fmt.Sprintf("GNRMC,,A,4459.%04d,N,09316.1000,W,5.4,45.0,,,,A", 1000+step*10)
	var sum byte
	for _, x := range []byte(v) {
		sum ^= x
	}
	return []byte(fmt.Sprintf("$%s*%02X\r\n", v, sum))
}
func lipPacket(step int, protected bool) []layer2.RawBurst {
	var h pdu.DataHeader
	check(h.SetUDT(pdu.UDTHeader{SAP: enums.SAPUnifiedDataTransport, LLIDDestination: 99, LLIDSource: 1004, UDTFormat: enums.UDTLIP, Opcode: pdu.UDTOpcodeOutboundHeader, ProtectFlag: protected}))
	v := trunk.LIPShortReport{Latitude: 44.985, Longitude: -93.28 + float64(step)*0.0002, PositionError: 2, Velocity: 28, Direction: 4}
	p := must(v.Encode())
	return air(h, p[:], enums.DataTypeRate12)
}
func burst(raw layer2.RawBurst, index int) rf.Burst {
	c := layer2.CACH{TACT: pdu.TACT{TDMAChannel: index%2 == 1}}
	return rf.Burst{Data: raw, Sync: enums.SyncBSSourcedData, BS: true, HasCACH: true, CACH: layer2.CACHInterleave(must(c.Encode())), Stream: 1, Slot: int64(index), Seconds: float64(index)*0.03 + 0.0025}
}
func fixture() []rf.Burst {
	var left, right []layer2.RawBurst
	for _, step := range []int{0, 1, 2, 3, 4, 3, 2, 1} {
		left = append(left, air(header(1001, 4, 8), udpPacket(1001, 4001, report(step)), enums.DataTypeRate34)...)
		left = append(left, air(header(1002, 4, -1), udpPacket(1002, 10110, rmc(step)), enums.DataTypeRate12)...)
		right = append(right, air(header(1003, 4, -1), udpPacket(1003, 3003, hd(step)), enums.DataTypeRate1)...)
		right = append(right, lipPacket(step, false)...)
		q := ars.NewQuery()
		right = append(right, air(header(1003, 4, 8), udpPacket(1003, 4005, must(q.AppendBinary(nil))), enums.DataTypeRate34)...)
		ack := must(tms.NewAck(4))
		right = append(right, air(header(1004, 4, -1), udpPacket(1004, 4007, must(ack.AppendBinary(nil))), enums.DataTypeRate34)...)
	}
	var out []rf.Burst
	for i := 0; i < max(len(left), len(right)); i++ {
		for _, seq := range [][]layer2.RawBurst{left, right} {
			var raw layer2.RawBurst
			if i < len(seq) {
				raw = seq[i]
			} else {
				raw = must(layer2.BuildBurst(&pdu.PRFill{}, 3, layer2.SyncSourceBS))
			}
			out = append(out, burst(raw, len(out)))
		}
	}
	return out
}
func TestFleet(t *testing.T) {
	b := fixture()
	r := must(New(Options{Classify: true}))
	r.receive(b)
	var vector []string
	for _, v := range b {
		vector = append(vector, hex.EncodeToString(v.CACH[:])+hex.EncodeToString(v.Data[:]))
	}
	if os.Getenv("UPDATE_DMR_FIXTURE") != "1" && string(must(os.ReadFile("../../src/dmr/signal.json"))) != string(must(json.MarshalIndent(vector, "", "  "))) {
		t.Fatal("Rebuild IQ demo with UPDATE_DMR_FIXTURE=1 go test -run TestFleet")
	}
	if os.Getenv("UPDATE_DMR_FIXTURE") == "1" {
		check(os.WriteFile("../../src/dmr/signal.json", must(json.MarshalIndent(vector, "", "  ")), 0644))
	}
	counts := map[string]int{}
	for _, e := range r.events {
		if e.App != nil {
			counts[e.App.Protocol]++
			if e.App.Position != nil {
				counts["fix"]++
			}
		}
	}
	t.Log(counts)
	for _, p := range []string{"LRRP", "HDAP", "LIP", "NMEA", "ARS", "TMS"} {
		if counts[p] != 8 || counts["fix"] != 32 {
			for _, e := range r.events[:26] {
				t.Log(string(must(json.Marshal(e))))
			}
			t.Fatal(p)
		}
	}
}
