package main

import (
	"encoding/hex"
	"encoding/json"
	"os"
	"testing"

	"github.com/USA-RedDragon/dmrgo/v2/enums"
	"github.com/USA-RedDragon/dmrgo/v2/layer2"
	"github.com/USA-RedDragon/dmrgo/v2/layer2/pdu"
	"github.com/USA-RedDragon/dmrgo/v2/layer3"
	"github.com/USA-RedDragon/dmrgo/v2/rf"
)

func siteBurst(rest byte, second bool, active ...byte) layer2.RawBurst {
	payload := [8]byte{byte(pdu.CapacityPlusSegmentSingle)<<6 | rest}
	if second {
		payload[0] |= 0x20
	}
	copy(payload[1:], active)
	return must(layer2.BuildBurst(&pdu.CSBK{LastBlock: true, Opcode: pdu.CSBKCapacityPlusSiteStatus, FID: enums.FIDMotorola, RawPayload: payload}, 3, layer2.SyncSourceBS))
}

func granted(tg byte, rest byte, id uint64, privacy bool) []rf.Burst {
	lc := must(pdu.NewVoiceLC(true, uint32(tg), 1400, layer3.ServiceOptions{IsPrivacy: privacy}))
	lc.FLCO = pdu.FLCOCapacityPlusGroupVoiceGrant
	lc.FID = enums.FIDMotorola
	lc.RawPayload[4] = rest
	tx := must(layer2.NewVoiceTransmitter(&layer2.VoiceTransmitterOptions{LC: lc, ColorCode: 3}))
	var out []rf.Burst
	for _, h := range tx.Headers() {
		out = append(out, burst(h, len(out)*2))
	}
	slot := tone(id)
	for j := range 18 {
		b := burst(must(tx.AddBurst([3][9]byte{slot, slot, slot})), len(out)*2)
		b.Voice = enums.VoiceBurstA + enums.VoiceBurstType(j%6)
		b.Sync = enums.SyncNone
		if j%6 == 0 {
			b.Sync = enums.SyncBSSourcedVoice
		}
		out = append(out, b)
	}
	return append(out, burst(tx.Terminator(), len(out)*2))
}

func TestCapacityStatus(t *testing.T) {
	r := must(New(Options{}))
	r.receive([]rf.Burst{burst(siteBurst(3, false, 0x90, 42, 7), 0), burst(siteBurst(3, true), 1), burst(siteBurst(17, false), 2)})
	c := r.events[0].Control
	if c == nil || c.Rest != 3 || c.Activity == nil || len(*c.Activity) != 2 || (*c.Activity)[0] != (Assignment{1, 42, true}) || (*c.Activity)[1] != (Assignment{4, 7, true}) {
		t.Fatalf("unexpected status %s", must(json.Marshal(r.events[0])))
	}
	if idle := r.events[1].Control; idle == nil || idle.Activity == nil || len(*idle.Activity) != 0 || r.events[2].Control != nil {
		t.Fatal("empty activity or invalid rest slot")
	}
}
func TestCapacityVoice(t *testing.T) {
	for _, privacy := range []bool{false, true} {
		for _, late := range []bool{false, true} {
			r := must(New(Options{}))
			frames := granted(42, 3, 32, privacy)
			if late {
				frames = frames[len(frames)-19:]
			}
			r.receive(frames)
			var audio, grants, blocked int
			for _, e := range r.events {
				if e.Control != nil && e.Control.Kind == "Voice grant" && e.Control.Rest == 3 {
					grants++
				}
				if e.Voice != nil && e.Voice.Suppression == "privacy" {
					blocked++
				}
				if e.Audio != "" {
					audio++
					if e.Voice == nil || e.Voice.Source != 1400 || e.Voice.Target != 42 || !e.Voice.Group || privacy {
						t.Fatalf("wrong voice routing %+v", e.Voice)
					}
				}
			}
			if grants == 0 || (!privacy && (audio < 6 || !late && audio != 18)) || (privacy && blocked == 0) {
				t.Errorf("privacy %t late %t grants %d audio %d blocked %d", privacy, late, grants, audio, blocked)
			}
		}
	}
}

// Store just the distinct burst sequences. The browser test expands them
// into two simultaneous 4FSK carriers on opposite TDMA slots.
func TestCapacityFixture(t *testing.T) {
	air := func(raw layer2.RawBurst, slot int) string {
		b := burst(raw, slot-1)
		return hex.EncodeToString(b.CACH[:]) + hex.EncodeToString(b.Data[:])
	}
	vector := map[string][]string{
		"idle":    {air(siteBurst(1, false), 1), air(siteBurst(1, true), 2)},
		"busy":    {air(siteBurst(3, false, 0x90, 42, 7), 1), air(siteBurst(3, true, 0x90, 42, 7), 2)},
		"moved":   {air(siteBurst(3, false), 1), air(siteBurst(3, true), 2)},
		"remote":  {air(siteBurst(5, false), 1), air(siteBurst(5, true), 2)},
		"request": {air(siteBurst(5, false, 0x80, 42), 1), air(siteBurst(5, true, 0x80, 42), 2)},
	}
	for _, b := range granted(42, 3, 32, false) {
		vector["left"] = append(vector["left"], air(b.Data, 1))
	}
	for _, b := range granted(7, 3, 48, false) {
		vector["right"] = append(vector["right"], air(b.Data, 2))
	}
	const path = "../../scripts/dmr-capacity.json"
	data := must(json.MarshalIndent(vector, "", "  "))
	if os.Getenv("UPDATE_DMR_FIXTURE") == "1" {
		check(os.WriteFile(path, data, 0644))
	}
	if string(must(os.ReadFile(path))) != string(data) {
		t.Fatal("Regenerate with UPDATE_DMR_FIXTURE=1 go test -run TestCapacityFixture")
	}
}
