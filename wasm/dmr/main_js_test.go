package main

import (
	"syscall/js"
	"testing"
)

func TestDecoderWorker(t *testing.T) {
	worker := new(decoderWorker)
	run := js.FuncOf(worker.dispatch)
	defer run.Release()
	samples := js.Global().Get("Uint8Array")
	for _, tt := range []struct {
		name string
		args []any
		want string
	}{
		{"missing arguments", []any{"feed"}, "Bad DMR request"},
		{"invalid repeater", []any{"start", "{}", 0, 9}, "Bad DMR repeater number"},
		{"open", []any{"start", "{}", 0, 1}, ""},
		{"isolated receivers", []any{"flush", nil, 1, 2}, "Inactive DMR receiver"},
		{"partial IQ", []any{"feed", samples.New(7), 1, 1}, "Bad DMR block"},
		{"wrong sample type", []any{"feed", "12345678", 1, 1}, "Bad DMR block"},
		{"complete IQ", []any{"feed", samples.New(512), 1, 1}, ""},
		{"flush", []any{"flush", nil, 2, 1}, ""},
		{"stop all", []any{"close", "", 0, 0}, ""},
		{"released receiver", []any{"flush", nil, 3, 1}, "Inactive DMR receiver"},
	} {
		if got := run.Invoke(tt.args...).String(); got != tt.want {
			t.Errorf("%s got %q, want %q", tt.name, got, tt.want)
		}
	}
}
