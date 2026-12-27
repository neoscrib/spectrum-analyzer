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

// Preserve independent reasons through repeated headers and embedded LC.
// The strongest indication supplies the label. All of them suppress audio.
type voiceSignals uint8

const (
	piHeader voiceSignals = 1 << iota
	servicePrivacy
	linkProtection
	unsupportedFID
	invalidGrant
)

func linkSignals(privacy, protect bool) voiceSignals {
	var signals voiceSignals
	if privacy {
		signals |= servicePrivacy
	}
	if protect {
		signals |= linkProtection
	}
	return signals
}

func (s voiceSignals) describe() (string, string) {
	if s == 0 {
		return "", ""
	}
	state := "unsupported"
	if s&(piHeader|servicePrivacy) != 0 {
		state = "privacy"
	} else if s&linkProtection != 0 {
		state = "protected"
	}
	var reasons []string
	if s&piHeader != 0 {
		reasons = append(reasons, "Privacy Indicator (PI) header")
	}
	if s&servicePrivacy != 0 {
		reasons = append(reasons, "Service Options privacy bit")
	}
	if s&linkProtection != 0 {
		reasons = append(reasons, "Link Control Protect Flag (PF)")
	}
	if s&unsupportedFID != 0 {
		reasons = append(reasons, "Unsupported voice format (FID 0xC2)")
	}
	if s&invalidGrant != 0 {
		reasons = append(reasons, "Invalid Capacity Plus voice grant")
	}
	return state, strings.Join(reasons, " · ")
}

// Lane distinguishes the two alternating phases even without CACH. Only
// the parent event's Slot is evidence of an absolute timeslot number.
type VoiceInfo struct {
	ID, Target, Source    uint32
	Lane                  int
	Group, Emergency, End bool
	Suppression, Reason   string `json:",omitempty"`
	Alias                 string `json:",omitempty"`
}
type voiceChannel struct {
	rx      *voice.Receiver
	stream  int
	last    float64
	color   *uint8
	call    VoiceInfo
	signals voiceSignals
}

func (c *voiceChannel) reset() {
	c.rx.Reset()
	c.color = nil
	c.call = VoiceInfo{}
	c.signals = 0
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
	signals := c.grant(lb, m, e)
	if lb.Kind == layer2.KindData && lb.SlotType.DataType == enums.DataTypePIHeader {
		signals |= piHeader
	}
	if m.LCDone && m.HasLC {
		so, ok := m.LC.ServiceOptions()
		signals |= linkSignals(ok && so.IsPrivacy, m.LC.ProtectFlag())
	}
	for _, ev := range c.rx.Decoded(time.Duration(e.At*1e9), lb, m.Hint, r.voiceScratch[:0]) {
		switch ev.Kind {
		case voice.EventCallEnd:
			if c.call.ID != 0 {
				c.call.End = true
				e.Voice = ptr(c.call)
			}
			c.call = VoiceInfo{}
			c.signals = 0
		case voice.EventPIHeader:
			signals |= piHeader
		case voice.EventCallStart:
			call := ev.Call
			if call.Origin != voice.OriginHeader && call.Origin != voice.OriginEmbedded && call.Origin != voice.OriginExpected {
				continue
			}
			r.serial++
			c.call = VoiceInfo{ID: r.serial, Lane: i + 1, Target: call.Target, Source: call.Source, Group: call.Group, Emergency: call.Options.IsEmergency}
			signals |= linkSignals(call.Options.IsPrivacy, call.LC.ProtectFlag())
			if call.FID == 0xc2 {
				signals |= unsupportedFID
			}
		case voice.EventTalkerAlias:
			c.call.Alias = strings.TrimSpace(string(ev.Text))
		case voice.EventVoice:
			if ev.Call.Options.IsPrivacy {
				signals |= servicePrivacy
			}
			if c.call.ID == 0 || c.signals|signals != 0 || ev.Call.Origin == voice.OriginUnknown {
				continue
			}
			var raw [27]byte
			for j, s := range ev.Burst.VoiceSlots() {
				copy(raw[9*j:], s[:])
			}
			e.Audio = hex.EncodeToString(raw[:])
		}
	}
	c.signals |= signals
	if c.signals != 0 {
		e.Audio = ""
		if signals != 0 || c.call.Suppression == "" {
			c.call.Suppression, c.call.Reason = c.signals.describe()
		}
		if lb.Kind == layer2.KindVoice || signals != 0 {
			e.State, e.Reason = c.call.Suppression, c.call.Reason
		}
	}
	if c.call.ID != 0 {
		e.Voice = ptr(c.call)
	}
	if lb.Kind == layer2.KindData && (lb.SlotType.DataType == enums.DataTypeIdle || lb.SlotType.DataType == enums.DataTypeTerminatorWithLC) {
		if e.Voice != nil {
			e.Voice.End = true
		}
		c.reset()
	}
}
