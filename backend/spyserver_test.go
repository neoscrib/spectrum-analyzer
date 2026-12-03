package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

type spyFakeOptions struct {
	tone           bool
	changingLimits bool
}

func fakeSpyServer(t *testing.T, restricted bool, gap bool, options ...spyFakeOptions) net.Listener {
	t.Helper()
	var opts spyFakeOptions
	if len(options) > 0 {
		opts = options[0]
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				var mu sync.Mutex
				send := func(kind, stream, seq uint32, body []byte) error {
					mu.Lock()
					defer mu.Unlock()
					data := make([]byte, 20+len(body))
					for i, v := range []uint32{spyVersion, kind, stream, seq, uint32(len(body))} {
						binary.LittleEndian.PutUint32(data[i*4:], v)
					}
					copy(data[20:], body)
					_, err := conn.Write(data)
					return err
				}
				words := func(values ...uint32) []byte {
					body := make([]byte, len(values)*4)
					for i, v := range values {
						binary.LittleEndian.PutUint32(body[i*4:], v)
					}
					return body
				}
				var streaming atomic.Bool
				var decimation atomic.Uint32
				var center atomic.Uint32
				center.Store(100000000)
				gain := uint32(12)
				canControl := uint32(1)
				minHz, maxHz := uint32(24000000), uint32(1766000000)
				if restricted {
					canControl = 0
					minHz = 99000000
					maxHz = 101000000
				}
				if opts.changingLimits {
					minHz = 26350000
				}
				var minimum atomic.Uint32
				minimum.Store(minHz)
				sendSync := func() {
					_ = send(1, 0, 0, words(canControl, gain, 100000000, center.Load(), 100000000, minimum.Load(), maxHz, minimum.Load(), maxHz, 1))
				}
				done := make(chan struct{})
				defer close(done)
				go func() {
					ticker := time.NewTicker(27 * time.Millisecond)
					defer ticker.Stop()
					var seq uint32
					var phase float64
					var audioPhase float64
					for {
						select {
						case <-done:
							return
						case <-ticker.C:
							if !streaming.Load() {
								continue
							}
							count := spyBlock
							rate := 2400000. / math.Exp2(float64(decimation.Load()))
							if opts.tone {
								count = min(spyBlock, int(rate*.027))
							}
							payload := make([]byte, count*2)
							for i := range payload {
								payload[i] = byte(center.Load() / 1000000)
							}
							if opts.tone {
								for i := 0; i < count; i++ {
									audioPhase += 2 * math.Pi * 1000 / rate
									phase += 2 * math.Pi * (100100000. - float64(center.Load()) + 2200*math.Sin(audioPhase)) / rate
									payload[i*2] = byte(math.Round(127.5 + 50*math.Cos(phase)))
									payload[i*2+1] = byte(math.Round(127.5 + 50*math.Sin(phase)))
								}
							}

							if gap && seq == 3 {
								seq++
							}
							if send(100, 1, seq, payload) != nil {
								return
							}
							seq++
							if opts.changingLimits && seq == 60 {
								minimum.Store(330000)
								// The remote server lifts an earlier frequency restriction
								// while IQ is flowing, without a retune or reconnect.
								_ = send(1, 0, 0, words(1, 12, 100000000, center.Load(), 100000000, 330000, maxHz, 330000, maxHz, 1))
							}
						}
					}
				}()
				for {
					var header [8]byte
					if _, err = io.ReadFull(conn, header[:]); err != nil {
						return
					}
					size := binary.LittleEndian.Uint32(header[4:])
					if size > 256 {
						return
					}
					body := make([]byte, size)
					if _, err = io.ReadFull(conn, body); err != nil {
						return
					}
					switch binary.LittleEndian.Uint32(header[:]) {
					case 0:
						deviceMin := uint32(24000000)
						if opts.changingLimits {
							deviceMin = 0
						}
						_ = send(0, 0, 0, words(3, 42, 2400000, 2000000, 8, 0, 29, deviceMin, 1766000000, 8, 0, 0))
						sendSync()
					case 2:
						if len(body) != 8 {
							return
						}
						key, value := binary.LittleEndian.Uint32(body), binary.LittleEndian.Uint32(body[4:])
						switch key {
						case 1:
							streaming.Store(value != 0)
						case 102:
							decimation.Store(value)
						case 101:
							center.Store(value)
							sendSync()
						case 2:
							gain = value
							sendSync()
						}
					case 3:
						_ = send(2, 0, 0, body)
					}
				}
			}()
		}
	}()
	return listener
}
func relayForFake(t *testing.T, restricted, gap bool, options ...spyFakeOptions) (*httptest.Server, *spyRelay) {
	t.Helper()
	fake := fakeSpyServer(t, restricted, gap, options...)
	relay := newSpyRelay("")
	relay.resolve = func(context.Context, string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("209.99.148.102")}, nil
	}
	relay.dial = func(ctx context.Context, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "tcp", fake.Addr().String())
	}
	server := httptest.NewServer(relay)
	t.Cleanup(server.Close)
	return server, relay
}
func relayClient(t *testing.T, server *httptest.Server) (*websocket.Conn, context.Context) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	header := http.Header{"Origin": []string{server.URL}}
	ws, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http"), &websocket.DialOptions{HTTPHeader: header})
	if err != nil {
		t.Fatal(err)
	}
	ws.SetReadLimit(16 + spyBlock*2)
	t.Cleanup(func() { _ = ws.CloseNow() })
	return ws, ctx
}
func spyTestRequest(t *testing.T, ctx context.Context, ws *websocket.Conn, value any) map[string]json.RawMessage {
	t.Helper()
	data, _ := json.Marshal(value)
	if err := ws.Write(ctx, websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
	for {
		kind, data, err := ws.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if kind == websocket.MessageText {
			var reply map[string]json.RawMessage
			if err = json.Unmarshal(data, &reply); err != nil {
				t.Fatal(err)
			}
			return reply
		}
	}
}
func TestSpyServerRelayNegotiationAndRetune(t *testing.T) {
	server, _ := relayForFake(t, false, false)
	ws, ctx := relayClient(t, server)
	reply := spyTestRequest(t, ctx, ws, map[string]any{"type": "open", "id": 1, "args": "sdr://radio.example:5555", "sampleRate": 2400000})
	var info spyInfo
	if err := json.Unmarshal(reply["result"], &info); err != nil {
		t.Fatal(string(reply["error"]), err)
	}
	if info.NativeRate != 2400000 || info.Gain.Unit != "index" || info.UsableBandwidthHz != 2000000 || !info.CanControl {
		t.Fatal(info)
	}
	for generation, center := range []uint32{100000000, 101000000} {
		reply = spyTestRequest(t, ctx, ws, map[string]any{"type": "configure", "id": generation + 2, "center": center, "gain": 12, "ppm": 0, "sampleRate": 2400000})
		if reply["error"] != nil {
			t.Fatal(string(reply["error"]))
		}
		var result struct {
			Generation uint32 `json:"generation"`
		}
		_ = json.Unmarshal(reply["result"], &result)
		if result.Generation != uint32(generation+1) {
			t.Fatal(result)
		}
		for {
			kind, data, err := ws.Read(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if kind != websocket.MessageBinary {
				continue
			}
			if string(data[:4]) != "SIQ1" || binary.LittleEndian.Uint32(data[12:]) != uint32(generation+1) || binary.LittleEndian.Uint32(data[4:]) != 0 || len(data) != 16+spyBlock*2 {
				t.Fatal("Invalid IQ header")
			}
			if data[16] != byte(center/1000000) {
				t.Fatal("Stale IQ survived a retune")
			}
			break
		}
	}
}

func TestSpyServerLiveTuningLimits(t *testing.T) {
	server, _ := relayForFake(t, false, false, spyFakeOptions{changingLimits: true})
	ws, ctx := relayClient(t, server)
	reply := spyTestRequest(t, ctx, ws, map[string]any{"type": "open", "id": 1, "args": "sdr://radio.example", "sampleRate": 2400000})
	var initial spyInfo
	if err := json.Unmarshal(reply["result"], &initial); err != nil || initial.MinHz != 26350000 {
		t.Fatal(reply, initial, err)
	}
	spyTestRequest(t, ctx, ws, map[string]any{"type": "configure", "id": 2, "center": 100000000, "gain": 12, "ppm": 0})
	for {
		kind, data, err := ws.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if kind != websocket.MessageText {
			continue
		}
		var update struct {
			Type string  `json:"type"`
			Info spyInfo `json:"info"`
		}
		if err := json.Unmarshal(data, &update); err != nil || update.Type != "info" || update.Info.MinHz != 330000 {
			t.Fatal(string(data), err)
		}
		break
	}
	// No reconnect: a frequency outside the initial slice is now permitted by
	// the latest server limits, including in the configure response metadata.
	reply = spyTestRequest(t, ctx, ws, map[string]any{"type": "configure", "id": 3, "center": 7200000, "gain": 12, "ppm": 0})
	var tuned struct {
		Generation uint32  `json:"generation"`
		Info       spyInfo `json:"info"`
	}
	if err := json.Unmarshal(reply["result"], &tuned); err != nil || tuned.Info.MinHz != 330000 || tuned.Info.Center != 7200000 || tuned.Generation != 2 {
		t.Fatal(reply, tuned, err)
	}
}

func TestSpyServerRestrictedGainAndSequenceGap(t *testing.T) {
	t.Run("restricted", func(t *testing.T) {
		server, _ := relayForFake(t, true, false)
		ws, ctx := relayClient(t, server)
		reply := spyTestRequest(t, ctx, ws, map[string]any{"type": "open", "id": 1, "args": "sdr://radio.example", "sampleRate": 2400000})
		var info spyInfo
		_ = json.Unmarshal(reply["result"], &info)
		if info.Gain.Min != 12 || info.Gain.Max != 12 || info.CanControl {
			t.Fatal(info)
		}
		reply = spyTestRequest(t, ctx, ws, map[string]any{"type": "configure", "id": 2, "center": 100000000, "gain": 13, "ppm": 0, "sampleRate": 2400000})
		if !strings.Contains(string(reply["error"]), "does not permit") {
			t.Fatal(reply)
		}
	})
	t.Run("restricted frequency", func(t *testing.T) {
		server, _ := relayForFake(t, true, false)
		ws, ctx := relayClient(t, server)
		spyTestRequest(t, ctx, ws, map[string]any{"type": "open", "id": 1, "args": "sdr://radio.example", "sampleRate": 2400000})
		reply := spyTestRequest(t, ctx, ws, map[string]any{"type": "configure", "id": 2, "center": 7200000, "gain": 12, "ppm": 0})
		if !strings.Contains(string(reply["error"]), "advertised limits") {
			t.Fatal(reply)
		}
	})
	t.Run("gap", func(t *testing.T) {
		server, _ := relayForFake(t, false, true)
		ws, ctx := relayClient(t, server)
		spyTestRequest(t, ctx, ws, map[string]any{"type": "open", "id": 1, "args": "sdr://radio.example", "sampleRate": 2400000})
		spyTestRequest(t, ctx, ws, map[string]any{"type": "configure", "id": 2, "center": 100000000, "gain": 12, "ppm": 0, "sampleRate": 2400000})
		for {
			kind, data, err := ws.Read(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if kind == websocket.MessageText {
				if !strings.Contains(string(data), "sequence gap") {
					t.Fatal(string(data))
				}
				break
			}
		}
	})
}
func TestSpyServerDestinationPolicy(t *testing.T) {
	for _, url := range []string{"http://radio.example:5555", "sdr://user:pass@radio.example", "sdr://radio.example/a", "sdr://radio.example?x=1", "sdr://radio.example:0", "sdr://radio.example:70000"} {
		if _, err := spyAddress(url); err == nil {
			t.Fatal(url)
		}
	}
	relay := newSpyRelay("")
	dialed := false
	relay.dial = func(context.Context, string) (net.Conn, error) { dialed = true; return nil, io.EOF }
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.1.2", "::1", "::ffff:192.168.1.5", "64:ff9b::a00:1"} {
		relay.resolve = func(context.Context, string) ([]netip.Addr, error) { return []netip.Addr{netip.MustParseAddr(ip)}, nil }
		if _, err := relay.connect(context.Background(), "sdr://radio.example"); err == nil || dialed {
			t.Fatal(ip, err, dialed)
		}
	}
	relay = newSpyRelay("radio.example:5555")
	relay.resolve = func(context.Context, string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("127.0.0.1")}, nil
	}
	relay.dial = func(_ context.Context, address string) (net.Conn, error) {
		if address != "127.0.0.1:5555" {
			t.Fatal(address)
		}
		return nil, io.EOF
	}
	_, _ = relay.connect(context.Background(), "sdr://radio.example")
	if _, err := relay.connect(context.Background(), "sdr://other.example"); err == nil {
		t.Fatal("Allowlist bypass")
	}
	server, _ := relayForFake(t, false, false)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_, response, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http"), &websocket.DialOptions{HTTPHeader: http.Header{"Origin": []string{"https://other.example"}}})
	if err == nil || response.StatusCode != http.StatusForbidden {
		t.Fatal(err, response)
	}
}
func TestSpyServerResamplingAndFormats(t *testing.T) {
	for _, rates := range [][2]float64{{192000, 2400000}, {3072000, 2400000}} {
		iq := make([]complex64, 32000)
		for i := range iq {
			angle := 2 * math.Pi * 12000 * float64(i) / rates[0]
			iq[i] = complex(float32(.4*math.Cos(angle)), float32(.4*math.Sin(angle)))
		}
		whole := newSpyResampler(rates[0], rates[1]).process(iq)
		r := newSpyResampler(rates[0], rates[1])
		var parts []byte
		for start := 0; start < len(iq); start += 307 {
			parts = append(parts, r.process(iq[start:min(start+307, len(iq))])...)
		}
		if string(whole) != string(parts) {
			t.Fatal("Resampler changed across packet boundaries")
		}
		phase := 0.
		count := 0
		for i := 102; i+3 < len(whole); i += 2 {
			a, b := float64(whole[i])-127.5, float64(whole[i+1])-127.5
			c, d := float64(whole[i+2])-127.5, float64(whole[i+3])-127.5
			phase += math.Atan2(d*a-c*b, c*a+d*b)
			count++
		}
		frequency := phase / float64(count) * rates[1] / (2 * math.Pi)
		if math.Abs(frequency-12000) > 5 {
			t.Fatal("Wrong resampled frequency", frequency)
		}
	}
	data := make([]byte, 8)
	binary.LittleEndian.PutUint16(data, 16384)
	binary.LittleEndian.PutUint16(data[2:], uint16(49152))
	iq, err := spyDecodeIQ(data[:4], 2, 0)
	if err != nil || real(iq[0]) != .5 || imag(iq[0]) != -.5 {
		t.Fatal(iq, err)
	}
	binary.LittleEndian.PutUint32(data, math.Float32bits(float32(math.NaN())))
	if _, err = spyDecodeIQ(data, 4, 0); err == nil {
		t.Fatal("Accepted NaN IQ")
	}
}
