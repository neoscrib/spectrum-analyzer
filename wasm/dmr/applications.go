package main

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/hytera/hdap"
	"github.com/USA-RedDragon/dmrgo/v2/ip"
	"github.com/USA-RedDragon/dmrgo/v2/lip"
	"github.com/USA-RedDragon/dmrgo/v2/mototrbo/ars"
	"github.com/USA-RedDragon/dmrgo/v2/mototrbo/lrrp"
	"github.com/USA-RedDragon/dmrgo/v2/mototrbo/tms"
	"github.com/USA-RedDragon/dmrgo/v2/nmea"
	"github.com/USA-RedDragon/dmrgo/v2/trunk"
)

type Position struct {
	Lat, Lon                         float64
	UTC                              string   `json:",omitempty"`
	Speed, Heading, Altitude, Radius *float64 `json:",omitempty"`
	ElapsedCode                      *uint8   `json:",omitempty"`
	Accuracy                         string   `json:",omitempty"`
}
type Application struct {
	Protocol, Confidence, Evidence string
	Message, Note                  string    `json:",omitempty"`
	Fields                         any       `json:",omitempty"`
	Position                       *Position `json:",omitempty"`
}
type bearer uint8

const (
	udp bearer = 1 << iota
	short
	udt
)

type decoder struct {
	protocol string
	port     ip.Port
	carriers bearer
	strong   bool
	decode   func([]byte) *Application
}

var applications = []decoder{
	{"LIP", ip.PortLocation, udp | udt, false, decodeLIP},
	{"LRRP", ip.PortLRRP, udp | short, false, decodeLRRP},
	{"HDAP", ip.PortHyteraLocation, udp | short, true, decodeHDAP},
	{"NMEA", ip.PortNMEA, udp | short | udt, true, decodeNMEA},
	{"ARS", ip.PortARS, udp, false, decodeARS},
	{"TMS", ip.PortTMS, udp, false, decodeTMS},
}

func classify(h *Header, port ip.Port, p []byte) *Application {
	k := udp
	if h.SAP == uint8(enums.SAPShortData) {
		k = short
	}
	if h.UDT != nil {
		k = udt
	}
	var hits []*Application
	miss := "No validated application framing"
	for _, d := range applications {
		if d.carriers&k == 0 {
			continue
		}
		matched := k == udp && d.port == port
		if k == udt {
			if *h.UDT != uint8(enums.UDTLIP) && *h.UDT != uint8(enums.UDTNMEA) || (*h.UDT == uint8(enums.UDTLIP)) != (d.protocol == "LIP") {
				continue
			}
			matched = true
		}
		// LIP has no distinctive magic. Do not interpret arbitrary bits as coordinates.
		if d.protocol == "LIP" && !matched {
			continue
		}
		var m *Application
		if k == udt && d.protocol == "NMEA" {
			m = binaryNMEA(p)
		} else {
			m = d.decode(p)
		}
		if m == nil {
			if matched {
				miss = d.protocol + " hint · invalid or unsupported framing"
			}
			continue
		}
		m.Protocol = d.protocol
		m.Confidence = "probable"
		if matched || d.strong {
			m.Confidence = "confirmed"
		}
		if matched {
			if k == udt {
				m.Evidence += " · UDT format"
			} else {
				m.Evidence += fmt.Sprintf(" · UDP %d", port)
			}
		}
		hits = append(hits, m)
	}
	var best *Application
	for _, hit := range hits {
		if best == nil || best.Confidence == "probable" && hit.Confidence == "confirmed" {
			best = hit
		}
	}
	if best == nil {
		return &Application{Protocol: "Unknown", Confidence: "unknown", Evidence: miss}
	}
	var names []string
	for _, hit := range hits {
		if hit.Confidence == best.Confidence {
			names = append(names, hit.Protocol)
		}
	}
	if len(names) > 1 {
		return &Application{Protocol: "Ambiguous", Confidence: "ambiguous", Evidence: "Competing frames · " + strings.Join(names, ", ")}
	}
	if q := best.Position; q != nil {
		if best.Confidence != "confirmed" || !(q.Lat >= -90 && q.Lat <= 90 && q.Lon >= -180 && q.Lon <= 180) {
			best.Position = nil
			best.Note = "Position withheld · invalid or uncertain"
		} else {
			if q.Heading != nil && (*q.Heading >= 360 || *q.Heading < 0) {
				q.Heading = nil
			}
			if q.Speed != nil && (*q.Speed < 0 || math.IsInf(*q.Speed, 0) || math.IsNaN(*q.Speed)) {
				q.Speed = nil
			}
		}
	}
	return best
}
func utc(year uint16, month, day, hour, minute, second uint8, ms uint16) string {
	t := time.Date(int(year), time.Month(month), int(day), int(hour), int(minute), int(second), int(ms)*1e6, time.UTC)
	if year < 1980 || year > 9999 || int(t.Month()) != int(month) || t.Day() != int(day) || hour > 23 || minute > 59 || second > 59 {
		return ""
	}
	return t.Format(time.RFC3339Nano)
}
func decodeNMEA(p []byte) *Application {
	if len(p) < 10 || p[0] != '$' {
		return nil
	}
	a, err := nmea.ParseRMC(p)
	if err != nil {
		return nil
	}
	m := &Application{Message: "RMC", Evidence: "NMEA RMC fields and XOR checksum", Fields: string(p)}
	if !a.Valid || !a.HasPosition || a.Mode == 'N' {
		m.Note = "No valid GNSS fix"
		return m
	}
	q := &Position{Lat: a.Latitude, Lon: a.Longitude}
	if a.HasCourse {
		q.Heading = &a.Course
	}
	if a.HasSpeed {
		q.Speed = ptr(a.Speed * 1852 / 3600)
	}
	if a.HasDate && a.HasTime {
		q.UTC = utc(a.Year, a.Month, a.Day, a.Hour, a.Minute, a.Second, a.Millisecond)
	}
	m.Position = q
	return m
}
func decodeLRRP(p []byte) *Application {
	if len(p) < 3 || p[0] < 5 || p[0] > 21 || p[0]&1 == 0 && p[0] != 20 {
		return nil
	}
	var doc lrrp.Message
	if lrrp.DecodeMessageInto(&doc, p) != nil {
		return nil
	}
	m := &Application{Message: doc.Document.String(), Evidence: "LRRP document ID, MBXML length and tokens"}
	a := &doc.Report
	if result, ok := a.Outcome(); ok && result != 0 {
		m.Note = fmt.Sprintf("Result %d", result)
		return m
	}
	if doc.Document != lrrp.DocumentImmediateReport && doc.Document != lrrp.DocumentTriggeredReport && doc.Document != lrrp.DocumentUnsolicitedReport {
		return m
	}
	var q Position
	shapes := 0
	for _, present := range []bool{a.HasCircle2D, a.HasPoint2D, a.HasCircle3DWhole, a.HasCircle3D, a.HasPoint3D, a.HasPoint3DWhole, a.HasPoint3DAccuracy} {
		if present {
			shapes++
		}
	}
	if shapes != 1 {
		m.Note = "Missing or conflicting position shapes"
		return m
	}
	switch {
	case a.HasPoint2D:
		q.Lat, q.Lon = a.Point2D.Latitude, a.Point2D.Longitude
	case a.HasCircle2D:
		q.Lat, q.Lon, q.Radius = a.Circle2D.Latitude, a.Circle2D.Longitude, &a.Circle2D.Radius
	case a.HasCircle3D:
		q.Lat, q.Lon, q.Altitude, q.Radius = a.Circle3D.Latitude, a.Circle3D.Longitude, &a.Circle3D.Altitude, &a.Circle3D.Radius
	case a.HasCircle3DWhole:
		q.Lat, q.Lon, q.Altitude, q.Radius = a.Circle3DWhole.Latitude, a.Circle3DWhole.Longitude, ptr(float64(a.Circle3DWhole.Altitude)), ptr(float64(a.Circle3DWhole.Radius))
	case a.HasPoint3D:
		q.Lat, q.Lon, q.Altitude = a.Point3D.Latitude, a.Point3D.Longitude, &a.Point3D.Altitude
	case a.HasPoint3DWhole:
		q.Lat, q.Lon, q.Altitude = a.Point3DWhole.Latitude, a.Point3DWhole.Longitude, ptr(float64(a.Point3DWhole.Altitude))
	case a.HasPoint3DAccuracy:
		q.Lat, q.Lon, q.Altitude = a.Point3DAccuracy.Latitude, a.Point3DAccuracy.Longitude, &a.Point3DAccuracy.Altitude
	}
	if a.HasSpeed {
		q.Speed = &a.Speed
	} else if a.HasSpeedWhole {
		q.Speed = ptr(float64(a.SpeedWhole))
	}
	if a.HasDirection {
		q.Heading = ptr(float64(a.Direction) * 2)
	}
	if a.HasTime {
		t := a.Time
		q.UTC = utc(t.Year, t.Month, t.Day, t.Hour, t.Minute, t.Second, 0)
	}
	// Preserve the original token precision and presence flags for recognized
	// location shapes. Exclude text, ARS and other unrelated payloads.
	m.Fields = map[string]any{"document": doc.Document, "reportHex": hex.EncodeToString(p)}
	m.Position = &q
	return m
}
func decodeHDAP(p []byte) *Application {
	if len(p) < 7 || p[0]&127 != byte(hdap.ServiceLP) {
		return nil
	}
	a, err := hdap.DecodeMessage(p)
	if err != nil || !a.ChecksumOK() {
		return nil
	}
	m := &Application{Message: fmt.Sprintf("Location service 0x%04X", uint16(a.Opcode)), Evidence: "HDAP LP service, length, checksum and end marker"}
	var g hdap.GPSData
	var offset int
	switch a.Opcode {
	case hdap.LPConditionReport:
		v, err := hdap.DecodeLPReport(a.Payload)
		if err != nil {
			return nil
		}
		g = v.GPS
		offset = 8
		m.Message = "Condition report"
	case hdap.LPEmergencyReport:
		v, err := hdap.DecodeLPEmergency(a.Payload)
		if err != nil {
			return nil
		}
		g = v.GPS
		offset = 5
		m.Message = "Emergency report"
	case hdap.LPStandardAnswer:
		v, err := hdap.DecodeLPAnswer(a.Payload)
		if err != nil {
			return nil
		}
		if v.Result != 0 {
			m.Note = fmt.Sprintf("Result %d", v.Result)
			return m
		}
		g = v.GPS
		offset = 10
		m.Message = "Standard answer"
	default:
		m.Note = "Unsupported LP opcode"
		return m
	}
	if !g.Valid() || g.LatitudeMinutes >= 60 || g.LongitudeMinutes >= 60 || (g.NorthSouth != 'N' && g.NorthSouth != 'S') || (g.EastWest != 'E' && g.EastWest != 'W') {
		m.Note = "Invalid or unavailable GPS position"
		return m
	}
	wire := a.Payload[offset:]
	if len(wire) != 40 || wire[18] != '.' || wire[29] != '.' {
		return nil
	}
	for i, b := range wire[14:34] {
		if i != 4 && i != 9 && i != 15 && (b < '0' || b > '9') {
			return nil
		}
	}
	q := &Position{Lat: g.Latitude(), Lon: g.Longitude()}
	if !bytes.Contains(wire[1:13], []byte{0}) {
		q.UTC = utc(2000+uint16(g.Year), g.Month, g.Day, g.Hour, g.Minute, g.Second, 0)
	}
	if !bytes.Contains(wire[37:40], []byte{0}) {
		q.Heading = ptr(float64(g.Direction))
	}
	if speed, err := strconv.ParseFloat(string(g.Speed[:]), 64); err == nil {
		q.Speed = ptr(speed * 1852 / 3600)
	}
	m.Position = q
	m.Fields = string(wire)
	return m
}
func velocity(v uint8) *float64 {
	if v >= 127 {
		return nil
	}
	s := float64(v)
	if v > 28 {
		s = 16 * math.Pow(1.038, float64(v)-13)
	}
	return ptr(s / 3.6)
}

var lipAccuracy = [8]string{"<2 m", "<20 m", "<200 m", "<2 km", "<20 km", "≤200 km", ">200 km", ""}

func decodeLIP(p []byte) *Application {
	h, err := lip.DecodeHeader(p)
	if err != nil {
		return nil
	}
	m := &Application{Evidence: "ETSI LIP PDU structure"}
	if h.Short {
		if len(p) != 10 || p[9]&15 != 0 || bytes.Equal(p, make([]byte, 10)) {
			return nil
		}
		v := trunk.DecodeLIPShortReport([10]byte(p))
		m.Message = "Short location report"
		m.Fields = v
		q := &Position{Lat: v.Latitude, Lon: v.Longitude, Speed: velocity(v.Velocity), Heading: ptr(float64(v.Direction) * 22.5)}
		q.Accuracy = lipAccuracy[v.PositionError]
		q.ElapsedCode = &v.TimeElapsed
		m.Position = q
		return m
	}
	if h.Extension == lip.ExtensionLongReport {
		v, err := lip.DecodeLongReport(p)
		if err != nil {
			return nil
		}
		m.Message = "Long location report"
		m.Fields = map[string]any{"timeType": v.Time.Type, "shape": v.Location.Shape, "velocityType": v.Velocity.Type, "reportHex": hex.EncodeToString(p)}
		l := v.Location
		if l.Shape != lip.ShapeNone && l.Shape != lip.ShapeArc {
			q := &Position{Lat: l.Latitude, Lon: l.Longitude}
			if v.Time.Type == lip.TimeElapsed {
				q.ElapsedCode = &v.Time.Elapsed
			}
			if l.Shape == lip.ShapePointPositionError {
				q.Accuracy = lipAccuracy[l.PositionError]
			}
			if !l.AltitudeUserDefined {
				switch n := float64(l.Altitude); {
				case n > 0 && n <= 1201:
					q.Altitude = ptr(n - 201)
				case n > 1201 && n <= 1926:
					q.Altitude = ptr(1000 + (n-1201)*2)
				case n > 1926 && n < 2047:
					q.Altitude = ptr(2450 + (n-1926)*75)
				}
			}
			if v.Velocity.Type != lip.VelocityNone {
				q.Speed = velocity(v.Velocity.Horizontal)
			}
			if v.Velocity.Type >= lip.VelocityHorizontalDirection {
				q.Heading = ptr(float64(v.Velocity.Direction) * 360 / 256)
			}
			m.Position = q
		} else {
			m.Note = "No point position"
		}
		return m
	}
	return nil
}
func decodeARS(p []byte) *Application {
	if len(p) < 3 || int(be.Uint16(p)) != len(p)-2 {
		return nil
	}
	m, err := ars.DecodeMessage(p)
	if err != nil || len(m.Extra) != 0 || strings.Contains(m.Header.Type.String(), "(") {
		return nil
	}
	return &Application{Message: m.Header.Type.String(), Evidence: "ARS length, header type and fields"}
}
func decodeTMS(p []byte) *Application {
	if len(p) < 4 || int(be.Uint16(p)) != len(p)-2 {
		return nil
	}
	m, err := tms.DecodeMessage(p)
	if err != nil || m.Header.Type != tms.TypeText && m.Header.Type != tms.TypeAck && m.Header.Type != tms.TypeAvailability {
		return nil
	}
	if m.Header.Type == tms.TypeText && (len(m.Text) == 0 || len(m.Text)%2 != 0) || m.Header.Type != tms.TypeText && len(m.Text) > 0 {
		return nil
	}
	a := &Application{Message: m.Header.Type.String(), Evidence: "TMS length, type and extension layout"}
	if n, ok := m.Sequence(); ok {
		a.Fields = map[string]uint8{"sequence": n}
	}
	return a
}

// UDT NMEA is bit-packed, unlike the ASCII RMC carried by IP radios.
// Its UTC is time-of-day only. Never infer a date from the receive clock.
func binaryNMEA(p []byte) *Application {
	if len(p) != 10 && len(p) != 22 || p[0]&128 != 0 {
		return nil
	}
	a := trunk.DecodeNMEAShort([10]byte(p))
	m := &Application{Message: "Short NMEA", Fields: a, Evidence: "Binary NMEA length and coordinate fields"}
	seconds := a.TenSeconds * 10
	var course *float64
	if len(p) == 22 {
		b := trunk.DecodeNMEALong([22]byte(p))
		seconds = b.Seconds
		m.Message = "Long NMEA"
		m.Fields = b
		if b.Course < 360 {
			course = ptr(float64(b.Course))
		} else {
			m.Note = "Invalid course"
		}
	}
	if !a.Fix {
		m.Note = "No valid GNSS fix"
		return m
	}
	if a.LatDegrees >= 90 || a.LonDegrees >= 180 || a.LatMinutes >= 60 || a.LonMinutes >= 60 || a.LatFraction >= 10000 || a.LonFraction >= 10000 || a.Hours >= 24 || a.Minutes >= 60 || seconds >= 60 {
		return nil
	}
	coord := func(d, minutes uint8, f uint16, positive bool) float64 {
		v := float64(d) + (float64(minutes)+float64(f)/10000)/60
		if positive {
			return v
		}
		return -v
	}
	q := &Position{Lat: coord(a.LatDegrees, a.LatMinutes, a.LatFraction, a.North), Lon: coord(a.LonDegrees, a.LonMinutes, a.LonFraction, a.East), Heading: course}
	if a.Speed != 127 {
		q.Speed = ptr(float64(a.Speed) * 1852 / 3600)
	}
	m.Position = q
	return m
}
