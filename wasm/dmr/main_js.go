package main

import (
	"encoding/json"
	"errors"
	"syscall/js"
)

// Each decoder worker owns the tuned receivers and one reusable I/Q transfer buffer.
type decoderWorker struct {
	channels [9]*Receiver
	buf      [65536 * 8]byte
}

func main() {
	worker := new(decoderWorker)
	js.Global().Set("spectrumDMR", js.FuncOf(worker.dispatch))
	select {}
}

func (w *decoderWorker) dispatch(_ js.Value, args []js.Value) any {
	if len(args) != 4 || args[3].Type() != js.TypeNumber {
		return "Bad DMR request"
	}
	id := args[3].Int()
	if id < 0 || id >= len(w.channels) || args[3].Float() != float64(id) {
		return "Bad DMR repeater number"
	}
	op := args[0].String()
	switch op {
	case "start":
		return w.start(id, args[1].String())
	case "close":
		clear(w.channels[:])
		return ""
	case "feed", "flush":
		rx := w.channels[id]
		if rx == nil {
			return "Inactive DMR receiver"
		}
		if args[2].Type() != js.TypeNumber {
			return "Bad DMR timestamp"
		}
		if err := w.process(rx, op, args[1], args[2].Float()); err != nil {
			return err.Error()
		}
		return drainEvents(rx)
	default:
		return "Unknown DMR request"
	}
}

func (w *decoderWorker) start(id int, raw string) string {
	var options Options
	if err := json.Unmarshal([]byte(raw), &options); err != nil {
		return err.Error()
	}
	rx, err := New(options)
	if err != nil {
		return err.Error()
	}
	w.channels[id] = rx
	return ""
}

func (w *decoderWorker) process(rx *Receiver, op string, block js.Value, seconds float64) error {
	if op == "flush" {
		if err := rx.radio.Flush(); err != nil {
			return err
		}
		rx.expire(seconds, true)
		return nil
	}
	if !block.InstanceOf(js.Global().Get("Uint8Array")) {
		return errors.New("Bad DMR block")
	}
	n := block.Length()
	if n > len(w.buf) || n%8 != 0 {
		return errors.New("Bad DMR block")
	}
	js.CopyBytesToGo(w.buf[:n], block)
	if _, err := rx.radio.Write(w.buf[:n]); err != nil {
		return err
	}
	// Leave time for acquisition lookback before expiring assemblies.
	rx.expire(seconds-0.5, false)
	return nil
}

// Empty blocks don't allocate a JSON result.
func drainEvents(rx *Receiver) string {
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
}
