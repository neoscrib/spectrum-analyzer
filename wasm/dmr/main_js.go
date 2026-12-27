package main

import (
	"encoding/json"
	"syscall/js"
)

// One instance per decoder worker. Only the decimated channel crosses
// this boundary, and empty blocks don't allocate a JSON result.
func main() {
	var channels [9]*Receiver
	var buf [65536 * 8]byte
	run := js.FuncOf(func(_ js.Value, a []js.Value) any {
		id := a[3].Int()
		if id < 0 || id >= len(channels) {
			return "Bad DMR repeater number"
		}
		rx := channels[id]
		switch a[0].String() {
		case "start":
			var o Options
			if err := json.Unmarshal([]byte(a[1].String()), &o); err != nil {
				return err.Error()
			}
			var err error
			channels[id], err = New(o)
			if err != nil {
				return err.Error()
			}
			return ""
		case "close":
			clear(channels[:])
			return ""
		case "feed":
			if rx == nil {
				return "Inactive DMR receiver"
			}
			n := a[1].Length()
			if n > len(buf) || n%8 != 0 {
				return "Bad DMR block"
			}
			js.CopyBytesToGo(buf[:n], a[1])
			if _, err := rx.radio.Write(buf[:n]); err != nil {
				return err.Error()
			}
			// Leave time for acquisition lookback before expiring assemblies.
			rx.expire(a[2].Float()-0.5, false)
		case "flush":
			if rx == nil {
				return "Inactive DMR receiver"
			}
			if err := rx.radio.Flush(); err != nil {
				return err.Error()
			}
			rx.expire(a[2].Float(), true)
		}
		if len(rx.events) == 0 {
			return ""
		}
		out, err := json.Marshal(rx.events)
		clear(rx.events)
		rx.events = rx.events[:0]
		if err != nil {
			return err.Error()
		}
		return string(out)
	})
	js.Global().Set("spectrumDMR", run)
	select {}
}
