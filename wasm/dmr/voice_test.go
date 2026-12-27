package main

import (
	"encoding/hex"
	"encoding/json"
	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/layer2"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/pdu"
	"github.com/USA-RedDragon/dmrgo/v2/layer3"
	"github.com/USA-RedDragon/dmrgo/v2/rf"
	"github.com/USA-RedDragon/dmrgo/v2/vocoder"
	"os"
	"testing"
)

// Standard AMBE+2 diagnostic tone in 31.25 Hz steps.
func tone(id uint64) [9]byte {
	bits := uint64(0xff2)<<37 | (id<<4|id>>4)<<25 | ((id&15)<<7|id>>1)<<14 | (id&1)<<13 | id<<5
	var f vocoder.AMBEFrame
	for i := range f {
		f[i] = byte(bits << 7 >> (48 - i*8))
	}
	return must(vocoder.EncodeAMBE72(f))
}

func voiceCall(target, src uint32, id uint64, private bool, n int) []layer2.RawBurst {
	lc := must(pdu.NewVoiceLC(true, target, src, layer3.ServiceOptions{IsPrivacy: private}))
	tx := must(layer2.NewVoiceTransmitter(&layer2.VoiceTransmitterOptions{LC: lc, ColorCode: 3}))
	out := tx.Headers()
	slot := tone(id)
	for range n * 6 {
		out = append(out, must(tx.AddBurst([3][9]byte{slot, slot, slot})))
	}
	return append(out, tx.Terminator())
}
func voiceFixture() []rf.Burst {
	var frames []rf.Burst
	for _, n := range []int{12, 2} {
		left := voiceCall(70001, 1001, 32, false, n)
		right := voiceCall(91, 1002, 48, n == 2, n)
		for k := range left {
			for _, raw := range []layer2.RawBurst{left[k], right[k]} {
				b := burst(raw, len(frames))
				j := k - (len(left) - 1 - n*6)
				if j >= 0 && j < n*6 {
					b.Voice = enums.VoiceBurstA + enums.VoiceBurstType(j%6)
					b.Sync = enums.SyncNone
					if j%6 == 0 {
						b.Sync = enums.SyncBSSourcedVoice
					}
				}
				frames = append(frames, b)
			}
		}
	}
	return frames
}
func TestVoice(t *testing.T) {
	frames := voiceFixture()
	r := must(New(Options{}))
	r.receive(frames)
	t.Logf("tones %x %x", tone(32), tone(48))
	var counts [3]int
	var blocked, ends int
	for _, e := range r.events {
		v := e.Voice
		if e.Audio != "" {
			if v == nil || v.Suppression != "" || v.End || e.Slot == 0 || v.Source != 1000+uint32(e.Slot) || len(e.Audio) != 54 {
				t.Fatalf("misrouted audio %+v", e)
			}
			counts[e.Slot]++
		}
		if v != nil && v.Suppression == "privacy" {
			blocked++
		}
		if v != nil && v.End {
			ends++
		}
	}
	if counts != [3]int{0, 84, 72} || blocked < 12 || ends != 4 {
		for _, e := range r.events[:6] {
			t.Log(string(must(json.Marshal(e))))
		}
		t.Fatalf("audio %v blocked %d ends %d", counts, blocked, ends)
	}
	var vector []string
	for _, v := range frames {
		vector = append(vector, hex.EncodeToString(v.CACH[:])+hex.EncodeToString(v.Data[:]))
	}
	const path = "../../src/dmr/voice.json"
	data := must(json.MarshalIndent(vector, "", "  "))
	if os.Getenv("UPDATE_DMR_FIXTURE") == "1" {
		check(os.WriteFile(path, data, 0644))
	}
	if string(must(os.ReadFile(path))) != string(data) {
		t.Fatal("Regenerate with UPDATE_DMR_FIXTURE=1 go test -run TestVoice")
	}
}
func TestLateEntry(t *testing.T) {
	frames := voiceFixture()
	r := must(New(Options{}))
	for frames[0].Voice != enums.VoiceBurstA {
		frames = frames[1:]
	}
	r.receive(frames[:24])
	for _, e := range r.events[:6] {
		if e.Audio != "" {
			t.Fatal("played before embedded LC")
		}
	}
	if r.events[16].Audio == "" {
		t.Fatal("did not acquire via embedded LC")
	}
}

func TestVoiceAlongsideData(t *testing.T) {
	frames := fixture()
	speech := voiceFixture()
	// Keep the entire packet sequence on slot 2, including location reports.
	for i := 0; i < len(speech); i += 2 {
		frames[i] = speech[i]
	}
	r := newRx()
	r.receive(frames)
	var audio, fixes int
	for _, e := range r.events {
		if e.Audio != "" {
			if e.Slot != 1 || e.Voice == nil || e.Voice.Target != 70001 {
				t.Fatal("misrouted voice")
			}
			audio++
		}
		if e.Slot == 2 && e.App != nil && e.App.Position != nil {
			fixes++
		}
	}
	if audio != 84 || fixes != 16 {
		t.Fatalf("%d audio bursts, %d slot 2 fixes", audio, fixes)
	}
}

func TestVoicePrivacyChange(t *testing.T) {
	frames := voiceFixture()
	// Repeated header with unchanged addresses, now marked private.
	frames[20] = burst(voiceCall(70001, 1001, 32, true, 1)[0], 20)
	r := newRx()
	r.receive(frames[:56])
	if r.events[18].Audio == "" {
		t.Fatal("expected clear voice")
	}
	for _, e := range r.events[20:] {
		if e.Slot == 1 && e.Audio != "" {
			t.Fatal("protected call resumed before call boundary")
		}
	}
}

func TestVoiceIndications(t *testing.T) {
	for _, tc := range []struct {
		name, state, reason     string
		pi, so, pf, unsupported bool
	}{
		{"clear", "", "", false, false, false, false},
		{"indicator", "privacy", "Privacy Indicator (PI) header", true, false, false, false},
		{"service", "privacy", "Service Options privacy bit", false, true, false, false},
		{"flag", "protected", "Link Control Protect Flag (PF)", false, false, true, false},
		{"unsupported", "unsupported", "Unsupported voice format (FID 0xC2)", false, false, false, true},
		{"multiple", "privacy", "Privacy Indicator (PI) header · Service Options privacy bit · Link Control Protect Flag (PF)", true, true, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			lc := must(pdu.NewVoiceLC(true, 91, 1001, layer3.ServiceOptions{IsPrivacy: tc.so}))
			lc.ProtectFlag = tc.pf
			if tc.unsupported {
				lc.FID = 0xc2
			}
			opts := layer2.VoiceTransmitterOptions{LC: lc, ColorCode: 3}
			if tc.pi {
				opts.PIHeader = &pdu.PIHeader{Destination: 91}
			}
			tx := must(layer2.NewVoiceTransmitter(&opts))
			var frames []rf.Burst
			for _, h := range tx.Headers() {
				frames = append(frames, burst(h, len(frames)*2))
			}
			s := tone(32)
			for j := range 6 {
				b := burst(must(tx.AddBurst([3][9]byte{s, s, s})), len(frames)*2)
				b.Voice = enums.VoiceBurstA + enums.VoiceBurstType(j)
				b.Sync = enums.SyncNone
				if j == 0 {
					b.Sync = enums.SyncBSSourcedVoice
				}
				frames = append(frames, b)
			}
			frames = append(frames, burst(tx.Terminator(), len(frames)*2))
			r := newRx()
			r.receive(frames)
			for _, e := range r.events[len(frames)-7:] {
				if e.Voice == nil || e.Voice.Suppression != tc.state || e.Voice.Reason != tc.reason {
					t.Fatalf("%s unexpected call %+v", e.Burst, e.Voice)
				}
				if e.Voice.End {
					continue
				}
				if tc.state == "" {
					if e.Audio == "" {
						t.Fatal("missing clear voice")
					}
				} else if e.Audio != "" || e.State != tc.state || e.Reason != tc.reason {
					t.Fatalf("%s: audio %t state %s reason %s", e.Burst, e.Audio != "", e.State, e.Reason)
				}
			}
		})
	}
}
