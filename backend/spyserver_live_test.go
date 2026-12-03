package main

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

// Explicit opt-in: a short receive-only check of a supplied SpyServer.
func TestSpyServerLive(t *testing.T) {
	target := os.Getenv("SPYSERVER_LIVE_TARGET")
	if target == "" {
		t.Skip("Set SPYSERVER_LIVE_TARGET for an over-the-network IQ check")
	}
	server := httptest.NewServer(newSpyRelay(""))
	defer server.Close()
	ws, ctx := relayClient(t, server)
	response := spyTestRequest(t, ctx, ws, map[string]any{"type": "open", "id": 1, "args": target, "sampleRate": 2400000, "bandwidth": 250000, "minSampleRate": 240000})
	if response["error"] != nil {
		t.Fatal(string(response["error"]))
	}
	var info spyInfo
	if err := json.Unmarshal(response["result"], &info); err != nil {
		t.Fatal(string(response["error"]), err)
	}
	t.Logf("Connected: %s, native %.0f SPS, usable %.0f Hz, center %d, control %v", info.Name, info.NativeRate, info.UsableBandwidthHz, info.Center, info.CanControl)
	gain := float64(info.Gain.Min)
	if info.CanControl {
		gain = math.Min(12, float64(info.Gain.Max))
	}
	response = spyTestRequest(t, ctx, ws, map[string]any{"type": "configure", "id": 2, "center": info.Center, "gain": gain, "ppm": 0, "sampleRate": 2400000})
	if response["error"] != nil {
		t.Fatal(string(response["error"]))
	}
	var total int
	var power float64
	for total < 80*spyBlock {
		kind, data, err := ws.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if kind != 2 {
			t.Fatal(string(data))
		}
		if string(data[:4]) != "SIQ1" || binary.LittleEndian.Uint32(data[12:]) != 1 {
			t.Fatal("Invalid IQ header")
		}
		for _, b := range data[16:] {
			v := float64(b) - 127.5
			power += v * v
		}
		total += (len(data) - 16) / 2
	}
	if power == 0 {
		t.Fatal("Empty IQ")
	}
	t.Logf("Received %d ordered IQ samples; mean component power %.2f", total, power/float64(total*2))
}

// Run only from the browser harness; the generated signal is never a fallback
// for a real server. Both TCP negotiation and the actual relay are exercised.
func TestSpyServerBrowserFixture(t *testing.T) {
	if os.Getenv("SPYSERVER_BROWSER_FIXTURE") != "1" {
		t.Skip("Browser-only generated IQ fixture")
	}
	fake := fakeSpyServer(t, false, false, spyFakeOptions{tone: true, changingLimits: true})
	target := "sdr://" + fake.Addr().String()
	t.Setenv("SPYSERVER_ALLOWED_TARGETS", fake.Addr().String())
	root := os.Getenv("SPYSERVER_STATIC_DIR")
	handler, err := webHandler(newHandler("", http.DefaultClient), os.DirFS(root))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	defer server.Close()
	data, _ := json.Marshal(map[string]string{"app": server.URL, "target": target})
	fmt.Println("SPYSERVER_FIXTURE " + string(data))
	<-t.Context().Done()
}
