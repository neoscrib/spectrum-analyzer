// Receive-only DMR. One RF timeline, independent packet state for each
// logical channel. All expirations use sample time, including accelerated IQ.
package main

import (
	"fmt"
	"time"

	"github.com/USA-RedDragon/dmrgo/v2/data"
	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/layer2"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/pdu"
	"github.com/USA-RedDragon/dmrgo/v2/rf"
	"github.com/USA-RedDragon/dmrgo/v2/voice"
)

type Options struct {
	Classify     bool
	Network      int // Zero leaves compressed addresses unresolved.
	GroupNetwork int
}

type Event struct {
	Control      *Capacity  `json:",omitempty"`
	Voice        *VoiceInfo `json:",omitempty"`
	Audio        string     `json:",omitempty"`
	At           float64
	Slot         uint8
	Color        *uint8 `json:",omitempty"`
	Burst, State string
	Errors       int
	SyncDistance int
	Header       *Header      `json:",omitempty"`
	PayloadBytes *int         `json:",omitempty"`
	Reason, IP   string       `json:",omitempty"`
	Transport    *Transport   `json:",omitempty"`
	App          *Application `json:",omitempty"`
}
type Header struct {
	Format              string
	SAP                 uint8
	Service             string
	Source, Destination uint32
	Group               bool
	Blocks              int
	FSN, Sequence       *uint8 `json:",omitempty"`
	UDT                 *uint8 `json:",omitempty"`
	Detail              string `json:",omitempty"`
}

func ptr[T any](v T) *T { return &v }
func describe(h *pdu.DataHeader) *Header {
	sap, ok := h.SAP()
	dst, src, ids := h.Addresses()
	if !ok || !ids {
		return nil
	}
	group, _ := h.Group()
	blocks, _ := h.BlocksToFollow()
	out := &Header{Format: h.Format().String(), SAP: uint8(sap), Service: sap.String(), Source: src, Destination: dst, Group: group, Blocks: blocks}
	if v, ok := h.AsConfirmed(); ok {
		out.FSN = &v.FragmentSequenceNumber
		out.Sequence = &v.SendSequenceNumber
	}
	if v, ok := h.AsUnconfirmed(); ok {
		out.FSN = &v.FragmentSequenceNumber
	}
	if v, ok := h.AsDefinedData(); ok {
		out.Detail = fmt.Sprintf("%v · %d padding bits", v.DefinedData, v.BitPadding)
	}
	if v, ok := h.AsRawData(); ok {
		out.Detail = fmt.Sprintf("Raw · ports %d → %d · %d padding bits", v.SourcePort, v.DestinationPort, v.BitPadding)
	}
	if v, ok := h.AsStatusPrecoded(); ok {
		out.Detail = fmt.Sprintf("Status %d", v.StatusPrecoded)
	}
	if v, ok := h.AsUDT(); ok {
		out.UDT = ptr(uint8(v.UDTFormat))
		out.Detail = v.UDTFormat.String()
		out.Blocks = int(v.UAB) + 1
	}
	return out
}

type slotState struct {
	rx                          *data.Receiver
	stream                      int
	color                       uint8
	pending                     *Header
	last                        float64
	blockedState, blockedReason string
	afterPI                     bool
	chain                       *chain
}
type chain struct {
	src, dst  uint32
	sap, next uint8
	at        float64
	buf       []byte
}
type Receiver struct {
	status       [2]statusAssembly
	short        rf.ShortLC
	voices       [4]voiceChannel
	serial       uint32
	voiceScratch [voice.MaxEvents]voice.Event
	radio        *rf.Receiver
	monitor      rf.Monitor
	burst        layer2.Burst
	// TS1/TS2 and two separate phases when the absolute slot is unknown.
	slots   [4]slotState
	scratch [data.MaxEvents]data.Event
	events  []Event
	options Options
	net     network
}

func New(o Options) (*Receiver, error) {
	r := &Receiver{options: o}
	for i := range r.slots {
		// Keep bad-CRC diagnostics visible. No bad message reaches packet().
		rx, err := data.NewReceiver(&data.ReceiverConfig{AcceptBadCRC: true, MaxFragment: 3048, MaxMessage: 65535})
		if err != nil {
			return nil, err
		}
		r.slots[i].rx = rx
		r.voices[i].rx, err = voice.NewReceiver(&voice.ReceiverConfig{Lost: voiceTimeout})
		if err != nil {
			return nil, err
		}
	}
	var err error
	r.radio, err = rf.NewReceiver(&rf.RxConfig{Tier: rf.Tier1, Rate: 48000, Format: rf.IQFormatCF32, OnBursts: r.receive, OnShortLC: r.shortLinks})
	return r, err
}
func (r *Receiver) receive(bursts []rf.Burst) {
	for i := range bursts {
		r.consume(&bursts[i])
	}
}
func (s *slotState) reset() {
	s.rx.Reset()
	s.pending = nil
	s.chain = nil
	s.blockedState, s.blockedReason = "", ""
	s.afterPI = false
}
func (r *Receiver) expire(now float64, end bool) {
	r.net.expire(now)
	for i := range r.slots {
		s := &r.slots[i]
		if !end && now-s.last < 0.5 && (s.chain == nil || now-s.chain.at < 15) {
			continue
		}
		if s.pending != nil || s.chain != nil {
			reason := "Packet assembly timed out"
			if end {
				reason = "Incomplete at end of recording"
			}
			e := Event{At: now, Color: ptr(s.color), Header: s.pending, Burst: "Assembly", State: "incomplete", Reason: reason}
			if i < 2 {
				e.Slot = uint8(i + 1)
			}
			r.events = append(r.events, e)
		}
		if s.pending != nil || s.blockedState != "" || s.chain != nil {
			s.reset()
		}
	}
}
func (r *Receiver) consume(b *rf.Burst) {
	r.expire(b.Seconds, false)
	lb := &r.burst
	m, err := r.monitor.Burst(lb, b)
	switch b.Sync {
	case enums.SyncTDMA1Data, enums.SyncTDMA1Voice:
		m.Hint.Slot = enums.Slot1
	case enums.SyncTDMA2Data, enums.SyncTDMA2Voice:
		m.Hint.Slot = enums.Slot2
	}
	e := Event{At: b.Seconds, Slot: uint8(m.Hint.Slot), SyncDistance: b.Distance, State: "burst"}
	i := int(e.Slot) - 1
	if i < 0 {
		i = 2 + int(b.Slot&1)
	}
	s := &r.slots[i]
	defer func() { r.events = append(r.events, e) }()
	if err != nil {
		e.State = "rejected"
		e.Burst = "Undecodable"
		e.Reason = err.Error()
		s.reset()
		return
	}
	e.Burst = lb.Kind.String()
	r.controlLink(b, &e)
	r.voiceBurst(i, b, lb, m, &e)
	if lb.Kind != layer2.KindData {
		s.reset()
		return
	}
	t := lb.SlotType.DataType
	e.Burst = t.String()
	f := lb.FEC.Aggregate()
	e.Errors = int(f.ErrorsCorrected)
	if f.Uncorrectable {
		e.State = "rejected"
		e.Reason = "FEC or PDU integrity failure"
		e.Control = nil
		s.reset()
		return
	}
	cc := uint8(lb.SlotType.ColorCode)
	if c, ok := lb.Data.(*pdu.CSBK); ok {
		r.controlBlock(c, b, cc, &e)
	}
	e.Color = &cc
	if cc != s.color || s.stream != b.Stream {
		s.reset()
	}
	s.color = cc
	s.stream = b.Stream
	s.last = e.At
	if t == enums.DataTypePIHeader {
		s.reset()
		s.afterPI = true
		s.blockedState, s.blockedReason = "privacy", "Privacy Indicator (PI) header"
		if e.State == "burst" {
			e.State, e.Reason = s.blockedState, s.blockedReason
		}
		return
	}
	if t == enums.DataTypeIdle || t == enums.DataTypeTerminatorWithLC || t == enums.DataTypeVoiceLCHeader {
		if s.pending != nil {
			e.State = "incomplete"
			e.Reason = "Data interrupted"
			e.Header = s.pending
		}
		s.reset()
		return
	}
	if h, ok := lb.Data.(*pdu.DataHeader); ok {
		e.Header = describe(h)
		u, isUDT := h.AsUDT()
		c, confirmed := h.AsConfirmed()
		v, unconfirmed := h.AsUnconfirmed()
		sap, _ := h.SAP()
		// Keep the header's reason on its continuation blocks even if the
		// original header has expired from the inspector's history.
		switch {
		case s.afterPI:
			e.State, e.Reason = "privacy", "Data header after Privacy Indicator (PI) header"
		case isUDT && u.ProtectFlag:
			e.State, e.Reason = "protected", "UDT Protect Flag (PF)"
		case confirmed && c.Reserved:
			e.State, e.Reason = "unsupported", "Reserved bit in confirmed data header"
		case unconfirmed && v.Reserved:
			e.State, e.Reason = "unsupported", "Reserved bit in unconfirmed data header"
		case h.Format() == pdu.FormatProprietary:
			e.State, e.Reason = "unsupported", "Proprietary data header"
		case sap == enums.SAPProprietaryPacketData:
			e.State, e.Reason = "unsupported", "Proprietary packet data SAP"
		}
		if e.State != "burst" {
			s.reset()
			s.blockedState, s.blockedReason = e.State, e.Reason
			return
		}
		s.blockedState, s.blockedReason = "", ""
		if isUDT && (u.Reserved || int(u.PadNibble) > 24*(int(u.UAB)+1)-4) {
			e.State = "rejected"
			e.Reason = "Invalid UDT header or padding"
			s.reset()
			return
		}
		if e.Header == nil || e.Header.Source == 0 || e.Header.Destination == 0 {
			e.State = "unsupported"
			e.Reason = "Unsupported header or null address"
			s.reset()
			return
		}
		e.State = "header"
		if _, ok := h.AsStatusPrecoded(); ok {
			e.State = "verified"
			s.reset()
			return
		}
		if s.pending != nil {
			e.Reason = "Previous assembly interrupted or retried"
		}
		s.pending = e.Header
	} else if t != enums.DataTypeRate12 && t != enums.DataTypeRate34 && t != enums.DataTypeRate1 {
		return
	} else if s.blockedState != "" {
		e.State, e.Reason = s.blockedState, s.blockedReason
		return
	} else if s.pending == nil {
		e.State = "orphan"
		return
	} else {
		e.Header = s.pending
		e.State = "block"
	}
	for _, ev := range s.rx.Decoded(time.Duration(e.At*1e9), lb, m.Hint, r.scratch[:0]) {
		switch ev.Kind {
		case data.EventDelivered:
			msg := ev.Message
			s.pending = nil
			e.Header = describe(&msg.Header)
			if msg.BadCRC || msg.Proprietary != nil || e.Header == nil {
				if msg.BadCRC {
					e.State, e.Reason = "rejected", "Failed packet CRC"
				} else {
					e.State, e.Reason = "unsupported", "Unsupported data envelope"
				}
				s.reset()
				return
			}
			r.packet(&e, s, msg.Payload)
		case data.EventResponse:
			s.pending = nil
			e.State = "response"
			e.Reason = ev.Response.String()
		case data.EventCallEnd:
			if ev.Stats.BadCRC+ev.Stats.Lost+ev.Stats.Dropped > 0 {
				e.Reason = fmt.Sprintf("Previous call · %d CRC failures, %d lost, %d dropped", ev.Stats.BadCRC, ev.Stats.Lost, ev.Stats.Dropped)
			}
		}
	}
}

// Only CRC-verified link packets reach this point. Keep the first fragment
// out of the IP decoder until the entire FSN chain has closed (361-1 §9.3.25).
func (r *Receiver) packet(e *Event, s *slotState, p []byte) {
	h := e.Header
	if h.Sequence != nil && h.FSN != nil && *h.FSN != 8 {
		seq := *h.FSN & 7
		if seq == 0 {
			s.chain = &chain{src: h.Source, dst: h.Destination, sap: h.SAP}
		}
		c := s.chain
		if c == nil || c.src != h.Source || c.dst != h.Destination || c.sap != h.SAP || c.next != seq || len(c.buf)+len(p) > 65535 {
			s.chain = nil
			e.State = "rejected"
			e.Reason = "Fragment sequence or size mismatch"
			return
		}
		c.buf = append(c.buf, p...)
		c.next = seq%7 + 1
		c.at = e.At
		if *h.FSN < 8 {
			e.State = "fragment"
			return
		}
		p = c.buf
		e.Reason = "Reassembled confirmed fragments"
	}
	s.chain = nil
	e.State = "verified"
	e.PayloadBytes = ptr(len(p))
	r.inspect(e, p)
}
