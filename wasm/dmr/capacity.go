package main

import (
	"time"

	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/layer2"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/pdu"
	"github.com/USA-RedDragon/dmrgo/v2/rf"
	"github.com/USA-RedDragon/dmrgo/v2/voice"
)

// RestLSN is a logical slot, not a carrier number. Only the site's
// operator-supplied channel plan can turn it into an RF frequency.
type Capacity struct {
	Rest     uint8
	Site     *uint8 `json:",omitempty"`
	Kind     string
	Activity *[]Assignment `json:",omitempty"`
}
type Assignment struct {
	LSN    uint8
	Target uint32
	Group  bool
}
type statusAssembly struct {
	assembler pdu.CapacityPlusSiteStatusAssembler
	stream    int
	color     uint8
	at        float64
}

// rf.Receiver reports CRC-checked short links just before their final
// burst. Attach them to that burst, so color and sample time stay paired.
func (r *Receiver) shortLinks(messages []rf.ShortLC) {
	for _, m := range messages {
		if _, ok := m.LC.AsCapacityPlusRestChannel(); ok {
			r.short = m
		}
	}
}
func (r *Receiver) controlLink(b *rf.Burst, e *Event) {
	if b.Stream == r.short.Stream && b.Slot == r.short.Slot {
		if p, ok := r.short.LC.AsCapacityPlusRestChannel(); ok && p.RestLSN > 0 && p.RestLSN <= pdu.CapacityPlusMaxLSN {
			e.Control = &Capacity{Rest: p.RestLSN, Site: ptr(p.Site), Kind: "Short LC"}
		}
	}
}
func (r *Receiver) controlBlock(c *pdu.CSBK, b *rf.Burst, cc uint8, e *Event) {
	if c.ProtectFlag || c.FEC.Uncorrectable {
		return
	}
	if p, ok := c.AsCapacityPlusNeighbors(); ok && p.RestLSN > 0 && p.RestLSN <= pdu.CapacityPlusMaxLSN && p.Count <= 6 {
		e.Control = &Capacity{Rest: p.RestLSN, Site: ptr(p.Site), Kind: "Neighbors"}
		return
	}
	p, ok := c.AsCapacityPlusSiteStatus()
	if !ok || p.RestLSN == 0 || p.RestLSN > pdu.CapacityPlusMaxLSN {
		return
	}
	info := &Capacity{Rest: p.RestLSN, Kind: "Site status"}
	if e.Control != nil && e.Control.Rest == p.RestLSN {
		info.Site = e.Control.Site
	}
	e.Control = info
	// The block's own timeslot bit also works before CACH slot lock.
	s := &r.status[0]
	if p.Slot2 {
		s = &r.status[1]
	}
	if s.stream != b.Stream || s.color != cc || e.At-s.at > 0.15 {
		s.assembler.Reset()
	}
	s.stream, s.color, s.at = b.Stream, cc, e.At
	done, err := s.assembler.Add(&p)
	if err != nil || !done {
		return
	}
	a, err := s.assembler.Activity()
	if err != nil || a.RestLSN != p.RestLSN {
		return
	}
	entries := []Assignment{}
	for lsn := uint8(1); lsn <= pdu.CapacityPlusMaxLSN; lsn++ {
		if tg, ok := a.Talkgroup(lsn); ok {
			entries = append(entries, Assignment{LSN: lsn, Target: uint32(tg), Group: true})
		} else if id, ok := a.RadioTarget(lsn); ok {
			// A radio target may mean voice or data. It isn't proof of a voice call.
			entries = append(entries, Assignment{LSN: lsn, Target: uint32(id)})
		}
	}
	info.Activity = &entries
}

// A Motorola voice grant (FLCO 4/7) carries the call as well as the new
// rest slot. The standard voice state machine only accepts FLCO 0/3.
// Normalize checked full link control without changing the voice bits.
func (c *voiceChannel) grant(lb *layer2.Burst, m rf.MonitorBurst, e *Event) voiceSignals {
	if !m.LCDone || m.LC.FID() != enums.FIDMotorola {
		return 0
	}
	lc := pdu.DecodeFullLinkControlBytes(m.LC)
	var v voice.Call
	var rest uint8
	if g, ok := lc.AsCapacityPlusGroupVoiceGrant(); ok {
		v = voice.Call{Source: uint32(g.SourceAddress), Target: uint32(g.GroupAddress), Group: true, Options: g.ServiceOptions}
		rest = g.RestLSN
	} else if g, ok := lc.AsCapacityPlusPrivateVoiceGrant(); ok {
		v = voice.Call{Source: uint32(g.SourceAddress), Target: g.TargetAddress, Options: g.ServiceOptions}
		rest = g.RestLSN
	} else {
		return 0
	}
	signals := linkSignals(v.Options.IsPrivacy, lc.ProtectFlag)
	if !lc.ProtectFlag && !m.End && rest > 0 && rest <= pdu.CapacityPlusMaxLSN {
		e.Control = &Capacity{Rest: rest, Kind: "Voice grant"}
	}
	if v.Source == 0 || v.Target == 0 {
		return signals | invalidGrant
	}
	if lb.Kind == layer2.KindData {
		normalized, err := pdu.NewVoiceLC(v.Group, v.Target, v.Source, v.Options)
		if err != nil {
			return signals | invalidGrant
		}
		normalized.ProtectFlag = lc.ProtectFlag
		normalized.BurstDataType = lb.SlotType.DataType
		lb.Data = &normalized
	} else if c.call.ID == 0 || c.call.Source != v.Source || c.call.Target != v.Target || c.call.Group != v.Group {
		// A complete embedded Motorola grant also permits late entry. A site
		// activity bitmap alone never enables the vocoder.
		c.rx.Reset()
		c.call = VoiceInfo{}
		now := time.Duration(e.At * 1e9)
		c.rx.Expect(now, v, now+voiceTimeout)
	}
	return signals
}
