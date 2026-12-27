package main

import (
	"encoding/hex"
	"strings"
	"time"

	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/layer2"
	"github.com/USA-RedDragon/dmrgo/v2/rf"
	"github.com/USA-RedDragon/dmrgo/v2/voice"
)

const voiceTimeout = 720 * time.Millisecond

// Lane distinguishes the two alternating phases even without CACH. Only
// the parent event's Slot is evidence of an absolute timeslot number.
type VoiceInfo struct {
	ID, Target, Source                            uint32
	Lane                                          int
	Group, Protected, Emergency, Unsupported, End bool
	Alias                                         string `json:",omitempty"`
}
type voiceChannel struct {
	rx      *voice.Receiver
	stream  int
	last    float64
	color   *uint8
	call    VoiceInfo
	blocked bool
}

func (c *voiceChannel) reset() {
	c.rx.Reset()
	c.color = nil
	c.call = VoiceInfo{}
	c.blocked = false
}

func (r *Receiver) voiceBurst(i int, b *rf.Burst, lb *layer2.Burst, m rf.MonitorBurst, e *Event) {
	c := &r.voices[i]
	if c.stream != b.Stream || e.At-c.last > voiceTimeout.Seconds() {
		c.reset()
	}
	c.stream = b.Stream
	c.last = e.At
	var color *uint8
	if lb.Kind == layer2.KindData {
		if lb.FEC.Aggregate().Uncorrectable {
			c.reset()
			return
		}
		color = ptr(uint8(lb.SlotType.ColorCode))
	} else if lb.Kind == layer2.KindVoice {
		e.Burst = "Voice " + lb.VoiceBurst.String()
		if lb.HasEmbeddedSignalling() && !lb.FEC.EMB.Uncorrectable {
			color = ptr(uint8(lb.EmbeddedSignalling.ColorCode))
		}
	} else {
		return
	}
	if color != nil {
		if c.color != nil && *c.color != *color {
			c.reset()
		}
		c.color = color
	}
	e.Color = c.color
	pi := lb.Kind == layer2.KindData && lb.SlotType.DataType == enums.DataTypePIHeader
	// A privacy indication is sticky, even on a repeated header with
	// identical addresses. Unknown late-entry audio is never forwarded.
	protected := pi
	if m.LCDone && m.HasLC {
		so, ok := m.LC.ServiceOptions()
		protected = protected || m.LC.ProtectFlag() || (ok && so.IsPrivacy)
	}
	for _, ev := range c.rx.Decoded(time.Duration(e.At*1e9), lb, m.Hint, r.voiceScratch[:0]) {
		switch ev.Kind {
		case voice.EventCallEnd:
			if c.call.ID != 0 {
				c.call.End = true
				e.Voice = ptr(c.call)
			}
			c.call = VoiceInfo{}
			c.blocked = false
		case voice.EventPIHeader:
			protected = true
		case voice.EventCallStart:
			call := ev.Call
			if call.Origin != voice.OriginHeader && call.Origin != voice.OriginEmbedded {
				continue
			}
			r.serial++
			c.call = VoiceInfo{ID: r.serial, Lane: i + 1, Target: call.Target, Source: call.Source, Group: call.Group, Emergency: call.Options.IsEmergency, Unsupported: call.FID == 0xc2}
			protected = protected || call.Options.IsPrivacy || call.LC.ProtectFlag()
		case voice.EventTalkerAlias:
			c.call.Alias = strings.TrimSpace(string(ev.Text))
		case voice.EventVoice:
			if c.call.ID == 0 || c.blocked || protected || c.call.Unsupported || ev.Call.Origin == voice.OriginUnknown || ev.Call.Options.IsPrivacy {
				continue
			}
			var raw [27]byte
			for j, s := range ev.Burst.VoiceSlots() {
				copy(raw[9*j:], s[:])
			}
			e.Audio = hex.EncodeToString(raw[:])
		}
	}
	c.blocked = c.blocked || protected
	if c.call.ID != 0 {
		c.call.Protected = c.blocked
		e.Voice = ptr(c.call)
		if c.blocked {
			e.Audio = ""
			if lb.Kind == layer2.KindVoice {
				e.State = "protected"
				e.Reason = "Voice privacy indication"
			}
		}
	}
	if lb.Kind == layer2.KindData && (lb.SlotType.DataType == enums.DataTypeIdle || lb.SlotType.DataType == enums.DataTypeTerminatorWithLC) {
		if e.Voice != nil {
			e.Voice.End = true
		}
		c.reset()
	}
}
