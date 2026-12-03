package main

// SpyServer protocol v2: receive-only command adapter, not a general TCP proxy.
// Wire fields are little-endian. Protocol layouts are documented by Airspy's
// public header and SDR++'s SpyServer client; no third-party client code is used.
import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/coder/websocket"
)

const spyVersion = 2<<24 | 1700
const spyBlock = 65536
const spyMaxBody = 1 << 20

var spyCaptureRates = []int{2400000, 4000000, 6000000, 8000000, 10000000, 12000000, 16000000, 20000000}

type spyMessage struct {
	kind, stream, seq uint32
	body              []byte
}

func readSpyMessage(conn net.Conn) (spyMessage, error) {
	var header [20]byte
	if _, err := io.ReadFull(conn, header[:]); err != nil {
		return spyMessage{}, err
	}
	if binary.LittleEndian.Uint32(header[:])>>24 != 2 {
		return spyMessage{}, errors.New("Unsupported SpyServer protocol version.")
	}
	size := binary.LittleEndian.Uint32(header[16:])
	if size > spyMaxBody {
		return spyMessage{}, errors.New("SpyServer message is too large.")
	}
	m := spyMessage{kind: binary.LittleEndian.Uint32(header[4:]), stream: binary.LittleEndian.Uint32(header[8:]), seq: binary.LittleEndian.Uint32(header[12:]), body: make([]byte, size)}
	_, err := io.ReadFull(conn, m.body)
	return m, err
}
func spyWords(body []byte, count int) ([]uint32, error) {
	if len(body) < count*4 || len(body)%4 != 0 {
		return nil, errors.New("Malformed SpyServer status message.")
	}
	out := make([]uint32, len(body)/4)
	for i := range out {
		out[i] = binary.LittleEndian.Uint32(body[i*4:])
	}
	return out, nil
}
func writeSpyCommand(conn net.Conn, kind uint32, words ...uint32) error {
	data := make([]byte, 8+len(words)*4)
	binary.LittleEndian.PutUint32(data, kind)
	binary.LittleEndian.PutUint32(data[4:], uint32(len(words)*4))
	for i, v := range words {
		binary.LittleEndian.PutUint32(data[8+i*4:], v)
	}
	_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, err := io.Copy(conn, strings.NewReader(string(data)))
	return err
}
func spySetting(conn net.Conn, setting, value uint32) error {
	return writeSpyCommand(conn, 2, setting, value)
}

type spyInfo struct {
	Name      string `json:"name"`
	Transport string `json:"transport"`
	MinHz     uint32 `json:"minHz"`
	MaxHz     uint32 `json:"maxHz"`
	Gain      struct {
		Min  uint32 `json:"min"`
		Max  uint32 `json:"max"`
		Step uint32 `json:"step"`
		Auto bool   `json:"auto"`
		Unit string `json:"unit"`
	} `json:"gain"`
	PPM               bool    `json:"ppm"`
	NativeRate        float64 `json:"nativeRate"`
	NativeFormat      string  `json:"nativeFormat"`
	SampleRate        int     `json:"sampleRate"`
	Format            string  `json:"format"`
	SampleRates       []int   `json:"sampleRates"`
	MaxNativeRate     float64 `json:"maxNativeRate"`
	UsableBandwidthHz float64 `json:"usableBandwidthHz"`
	CanControl        bool    `json:"canControl"`
	Center            uint32  `json:"center"`
}
type spyRequest struct {
	Type          string   `json:"type"`
	ID            uint32   `json:"id"`
	Args          string   `json:"args"`
	SampleRate    int      `json:"sampleRate"`
	Bandwidth     float64  `json:"bandwidth"`
	MinSampleRate float64  `json:"minSampleRate"`
	Center        float64  `json:"center"`
	Gain          *float64 `json:"gain"`
	PPM           float64  `json:"ppm"`
}
type spyRelay struct {
	allowed map[string]bool
	slots   chan struct{}
	resolve func(context.Context, string) ([]netip.Addr, error)
	dial    func(context.Context, string) (net.Conn, error)
}

func newSpyRelay(targets string) *spyRelay {
	relay := &spyRelay{allowed: make(map[string]bool), slots: make(chan struct{}, 4)}
	for _, target := range strings.Split(targets, ",") {
		if target = strings.TrimSpace(target); target != "" {
			if !strings.HasPrefix(target, "sdr://") {
				target = "sdr://" + target
			}
			if address, err := spyAddress(target); err == nil {
				relay.allowed[address] = true
			}
		}
	}
	relay.resolve = func(ctx context.Context, host string) ([]netip.Addr, error) {
		return net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	}
	relay.dial = func(ctx context.Context, address string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 5 * time.Second, KeepAlive: 20 * time.Second}).DialContext(ctx, "tcp", address)
	}
	return relay
}
func spyAddress(value string) (string, error) {
	u, err := url.Parse(value)
	if err != nil || u.Scheme != "sdr" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") || len(value) > 512 {
		return "", errors.New("Enter an sdr://hostname:port address without credentials, a path or query.")
	}
	port := u.Port()
	if port == "" {
		port = "5555"
	}
	n, err := strconv.Atoi(port)
	if err != nil || n < 1 || n > 65535 {
		return "", errors.New("Invalid SpyServer port.")
	}
	return net.JoinHostPort(strings.ToLower(u.Hostname()), strconv.Itoa(n)), nil
}
func publicSpyIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
		return false
	}
	for _, prefix := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4", "2001:db8::/32", "64:ff9b::/96", "64:ff9b:1::/48", "2002::/16"} {
		if netip.MustParsePrefix(prefix).Contains(ip) {
			return false
		}
	}
	return true
}
func (r *spyRelay) connect(ctx context.Context, target string) (net.Conn, error) {
	address, err := spyAddress(target)
	if err != nil {
		return nil, err
	}
	if len(r.allowed) > 0 && !r.allowed[address] {
		return nil, errors.New("This SpyServer is not in the relay's SPYSERVER_ALLOWED_TARGETS allowlist.")
	}
	host, port, _ := net.SplitHostPort(address)
	ips, err := r.resolve(ctx, host)
	if err != nil || len(ips) == 0 {
		return nil, errors.New("Cannot resolve the SpyServer hostname.")
	}
	// Resolve once and dial the validated IP, preventing DNS-rebinding to the LAN.
	for _, ip := range ips {
		if !r.allowed[address] && !publicSpyIP(ip) {
			return nil, errors.New("Private SpyServers require this host:port in SPYSERVER_ALLOWED_TARGETS on the Spectrum server.")
		}
	}
	var conn net.Conn
	for _, ip := range ips {
		conn, err = r.dial(ctx, net.JoinHostPort(ip.String(), port))
		if err == nil {
			return conn, nil
		}
	}
	return nil, errors.New("Cannot reach SpyServer. Check the address and whether the remote server is online.")
}
func (r *spyRelay) ServeHTTP(w http.ResponseWriter, request *http.Request) {
	origin, err := url.Parse(request.Header.Get("Origin"))
	if request.Method != http.MethodGet || err != nil || (origin.Scheme != "http" && origin.Scheme != "https") || origin.Host != request.Host || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.Fragment != "" || request.Header.Get("Sec-Fetch-Site") == "cross-site" {
		http.Error(w, "Connect to SpyServer through Spectrum.", http.StatusForbidden)
		return
	}
	select {
	case r.slots <- struct{}{}:
		defer func() { <-r.slots }()
	default:
		http.Error(w, "SpyServer relay is busy; try again shortly.", http.StatusServiceUnavailable)
		return
	}
	ws, err := websocket.Accept(w, request, nil)
	if err != nil {
		return
	}
	defer ws.CloseNow()
	ws.SetReadLimit(2048)
	ctx, cancel := context.WithCancel(request.Context())
	defer cancel()
	commands := make(chan spyRequest, 4)
	idle := time.NewTimer(20 * time.Second)
	defer idle.Stop()
	go func() {
		defer cancel()
		for {
			kind, data, err := ws.Read(ctx)
			if err != nil {
				return
			}
			var c spyRequest
			if kind != websocket.MessageText || json.Unmarshal(data, &c) != nil {
				return
			}
			select {
			case commands <- c:
			case <-ctx.Done():
				return
			}
		}
	}()
	s := &spySession{ctx: ctx, ws: ws, relay: r}
	defer func() {
		if s.conn != nil {
			_ = s.conn.Close()
		}
	}()
	for {
		select {
		case <-idle.C:
			_ = s.send(map[string]any{"type": "error", "error": "SpyServer session expired before reception started."})
			return
		case <-ctx.Done():
			return
		case command := <-commands:
			var result any
			var err error
			switch command.Type {
			case "open":
				if s.conn != nil {
					err = errors.New("Receiver is already open.")
				} else {
					result, err = s.open(command.Args, command.SampleRate, command.Bandwidth, command.MinSampleRate)
				}
			case "configure":
				result, err = s.configure(command)
			case "close":
				_ = s.send(map[string]any{"id": command.ID, "result": true})
				return
			default:
				err = errors.New("Unsupported SpyServer command.")
			}
			if err != nil {
				_ = s.send(map[string]any{"type": "error", "error": err.Error()})
				return
			}
			if err = s.send(map[string]any{"id": command.ID, "result": result}); err != nil {
				return
			}
			if command.Type == "configure" {
				idle.Stop()
				if err = spySetting(s.conn, 1, 1); err != nil {
					return
				}
				s.streaming = true
			} else if command.Type == "open" {
				idle.Reset(20 * time.Second)
			}
		case m, ok := <-s.messages:
			if !ok {
				if ctx.Err() == nil {
					_ = s.send(map[string]any{"type": "error", "error": "SpyServer disconnected or stopped delivering samples."})
				}
				return
			}
			if err := s.consume(m); err != nil {
				_ = s.send(map[string]any{"type": "error", "error": err.Error()})
				return
			}
		}
	}
}

type spySession struct {
	ctx                        context.Context
	ws                         *websocket.Conn
	relay                      *spyRelay
	conn                       net.Conn
	messages                   chan spyMessage
	device, sync               []uint32
	info                       spyInfo
	decimation, format         uint32
	generation, sequence, ping uint32
	expectedSpySeq             *uint32
	center                     uint32
	streaming                  bool
	settle                     int
	pending                    []byte
	resampler                  *spyResampler
	nextSend                   time.Time
}

func (s *spySession) send(value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(s.ctx, 5*time.Second)
	defer cancel()
	return s.ws.Write(ctx, websocket.MessageText, data)
}
func (s *spySession) status(m spyMessage) error {
	var err error
	switch m.kind & 65535 {
	case 0:
		s.device, err = spyWords(m.body, 12)
	case 1:
		s.sync, err = spyWords(m.body, 9)
		if err == nil && (s.sync[5] > s.sync[6] || (len(s.device) > 0 && s.sync[1] > s.device[6])) {
			err = errors.New("SpyServer reported invalid receiver limits.")
		}
	}
	return err
}

// Client sync limits can change when another client joins or leaves. Keep the
// advertised slice, rather than replacing it with the device's hardware range.
func (s *spySession) syncCapabilities() bool {
	canControl := s.sync[0] != 0
	gainMin, gainMax := uint32(0), s.device[6]
	if !canControl {
		gainMin, gainMax = s.sync[1], s.sync[1]
	}
	changed := s.info.MinHz != s.sync[5] || s.info.MaxHz != s.sync[6] || s.info.CanControl != canControl || s.info.Gain.Min != gainMin || s.info.Gain.Max != gainMax
	s.info.MinHz, s.info.MaxHz = s.sync[5], s.sync[6]
	s.info.CanControl = canControl
	s.info.Gain.Min, s.info.Gain.Max = gainMin, gainMax
	return changed
}
func (s *spySession) open(target string, rate int, bandwidth, minimumRate float64) (spyInfo, error) {
	ctx, cancel := context.WithTimeout(s.ctx, 8*time.Second)
	defer cancel()
	conn, err := s.relay.connect(ctx, target)
	if err != nil {
		return spyInfo{}, err
	}
	s.conn = conn
	context.AfterFunc(s.ctx, func() { _ = conn.Close() })
	_ = conn.SetDeadline(time.Now().Add(8 * time.Second))
	body := append(make([]byte, 4), []byte("Spectrum Analyzer")...)
	binary.LittleEndian.PutUint32(body, spyVersion)
	command := make([]byte, 8)
	binary.LittleEndian.PutUint32(command[4:], uint32(len(body)))
	if _, err = conn.Write(append(command, body...)); err != nil {
		return spyInfo{}, err
	}
	for len(s.device) == 0 || len(s.sync) == 0 {
		m, e := readSpyMessage(conn)
		if e != nil {
			return spyInfo{}, fmt.Errorf("SpyServer handshake failed: %w", e)
		}
		if err = s.status(m); err != nil {
			return spyInfo{}, err
		}
	}
	d := s.device
	if d[2] < 48000 || d[2] > 80000000 || d[3] == 0 || d[4] > 24 || d[10] > d[4] || d[6] > 1000 || d[7] > d[8] || s.sync[5] > s.sync[6] {
		return spyInfo{}, errors.New("SpyServer reported invalid receiver capabilities.")
	}
	s.format = d[11]
	if s.format == 0 {
		s.format = 1
	}
	if s.format > 4 {
		return spyInfo{}, errors.New("This SpyServer forces an unsupported IQ format.")
	}
	maxRate := float64(d[2]) / math.Exp2(float64(d[10]))
	if !isSpyFinite(bandwidth) || bandwidth < 0 || bandwidth > 20000000 || !isSpyFinite(minimumRate) || minimumRate < 0 || minimumRate > 20000000 {
		return spyInfo{}, errors.New("Invalid requested SpyServer bandwidth.")
	}
	s.decimation = d[10]
	requestedRate := float64(rate)
	if bandwidth > 0 {
		requestedRate = math.Max(48000, minimumRate)
		bandwidth = math.Min(bandwidth, float64(d[3])/math.Exp2(float64(d[10])))
	}
	if rate > 2400000 {
		requestedRate = math.Max(requestedRate, float64(rate))
	}
	for stage := d[10]; stage <= d[4]; stage++ {
		if float64(d[2])/math.Exp2(float64(stage)) >= requestedRate && (bandwidth == 0 || float64(d[3])/math.Exp2(float64(stage)) >= bandwidth) {
			s.decimation = stage
		}
	}
	nativeRate := float64(d[2]) / math.Exp2(float64(s.decimation))
	allowed := false
	var rates []int
	for _, r := range spyCaptureRates {
		if r == 2400000 || float64(r) <= maxRate {
			rates = append(rates, r)
			if r == rate {
				allowed = true
			}
		}
	}
	if !allowed {
		return spyInfo{}, errors.New("Selected capture rate exceeds SpyServer's available sample rate.")
	}
	if nativeRate < 48000 || nativeRate > 20000000 {
		return spyInfo{}, errors.New("SpyServer must offer a stream between 48 kSPS and 20 MSPS.")
	}
	name := map[uint32]string{1: "Airspy One", 2: "Airspy HF+", 3: "RTL-SDR"}[d[0]]
	if name == "" {
		name = "SDR"
	}
	s.info = spyInfo{Name: "SpyServer · " + name, Transport: "WebSocket", MinHz: s.sync[5], MaxHz: s.sync[6], NativeRate: nativeRate, NativeFormat: []string{"", "cu8", "cs16", "cs24", "cf32"}[s.format], SampleRate: rate, Format: "cu8", SampleRates: rates, MaxNativeRate: math.Min(maxRate, 20000000), UsableBandwidthHz: math.Min(nativeRate, float64(d[3])/math.Exp2(float64(s.decimation))), CanControl: s.sync[0] != 0, Center: s.sync[3]}
	s.info.Gain.Step = 1
	s.info.Gain.Unit = "index"
	s.syncCapabilities()
	s.messages = make(chan spyMessage, 4)
	_ = conn.SetDeadline(time.Time{})
	go func() {
		defer close(s.messages)
		for {
			_ = conn.SetReadDeadline(time.Now().Add(20 * time.Second))
			m, err := readSpyMessage(conn)
			if err != nil {
				return
			}
			select {
			case s.messages <- m:
			case <-s.ctx.Done():
				return
			}
		}
	}()
	return s.info, nil
}
func (s *spySession) barrier() error {
	s.ping++
	if err := writeSpyCommand(s.conn, 3, s.ping); err != nil {
		return err
	}
	timer := time.NewTimer(6 * time.Second)
	defer timer.Stop()
	for {
		select {
		case <-s.ctx.Done():
			return s.ctx.Err()
		case <-timer.C:
			return errors.New("SpyServer did not acknowledge receiver settings.")
		case m, ok := <-s.messages:
			if !ok {
				return errors.New("SpyServer disconnected during tuning.")
			}
			if err := s.status(m); err != nil {
				return err
			}
			if m.kind&65535 == 2 && len(m.body) == 4 && binary.LittleEndian.Uint32(m.body) == s.ping {
				return nil
			}
		}
	}
}
func (s *spySession) configure(c spyRequest) (map[string]any, error) {
	if s.conn == nil {
		return nil, errors.New("Connect to SpyServer first.")
	}
	if (c.SampleRate != 0 && c.SampleRate != s.info.SampleRate) || math.IsNaN(c.Center) || math.IsInf(c.Center, 0) || c.Center != math.Trunc(c.Center) || c.Center < float64(s.sync[5]) || c.Center > float64(s.sync[6]) || c.PPM != 0 || c.Gain == nil || *c.Gain != math.Trunc(*c.Gain) || *c.Gain < 0 || *c.Gain > float64(s.device[6]) {
		return nil, errors.New("Choose a frequency and gain within SpyServer's advertised limits; PPM correction and automatic gain are unavailable.")
	}
	if s.sync[0] == 0 && uint32(*c.Gain) != s.sync[1] {
		return nil, errors.New("This SpyServer does not permit changing device gain.")
	}
	s.streaming = false
	if err := spySetting(s.conn, 1, 0); err != nil {
		return nil, err
	}
	if err := s.barrier(); err != nil {
		return nil, err
	}
	settings := [][2]uint32{{0, 1}, {100, s.format}, {102, s.decimation}, {101, uint32(c.Center)}}
	if s.sync[0] != 0 {
		settings = append(settings, [2]uint32{2, uint32(*c.Gain)})
	}
	digital := float64(s.decimation) * 3.01
	if s.device[0] == 1 {
		digital += float64(s.device[6]) - *c.Gain
	}
	settings = append(settings, [2]uint32{103, uint32(math.Round(digital))})
	for _, setting := range settings {
		if err := spySetting(s.conn, setting[0], setting[1]); err != nil {
			return nil, err
		}
	}
	if err := s.barrier(); err != nil {
		return nil, err
	}
	if s.sync[3] != uint32(c.Center) {
		return nil, errors.New("SpyServer did not accept the requested frequency. Its tuning range may have changed.")
	}
	s.center = uint32(c.Center)
	s.generation++
	s.sequence = 0
	s.expectedSpySeq = nil
	s.pending = nil
	s.nextSend = time.Time{}
	s.settle = int(s.info.NativeRate * .05)
	s.resampler = newSpyResampler(s.info.NativeRate, float64(s.info.SampleRate))
	s.info.Center = s.center
	s.syncCapabilities()
	return map[string]any{"generation": s.generation, "info": s.info}, nil
}
func (s *spySession) consume(m spyMessage) error {
	if err := s.status(m); err != nil {
		return err
	}
	kind := m.kind & 65535
	if kind == 1 && s.streaming && s.sync[3] != s.center {
		return errors.New("The remote server changed the received frequency; reception stopped to keep spectrum labels and IQ metadata accurate.")
	}
	if kind == 1 && s.syncCapabilities() {
		return s.send(map[string]any{"type": "info", "info": s.info})
	}
	if kind < 100 || kind > 103 || !s.streaming {
		return nil
	}
	if kind != 99+s.format || m.stream != 1 {
		return errors.New("SpyServer changed to an unexpected IQ format.")
	}
	if s.expectedSpySeq != nil && m.seq != *s.expectedSpySeq {
		return errors.New("SpyServer IQ sequence gap; reception stopped to preserve sample continuity.")
	}
	next := m.seq + 1
	s.expectedSpySeq = &next
	flags := m.kind >> 16
	if flags > 120 {
		return errors.New("Invalid SpyServer digital gain.")
	}
	width := []int{0, 1, 2, 3, 4}[s.format]
	if len(m.body) == 0 || len(m.body)%(width*2) != 0 {
		return errors.New("Malformed SpyServer IQ packet.")
	}
	samples := len(m.body) / (width * 2)
	if samples > max(65536, int(s.info.NativeRate*.5)) {
		return errors.New("SpyServer IQ packet exceeds the negotiated buffering limit.")
	}
	if s.settle > 0 {
		discard := min(s.settle, samples)
		m.body = m.body[discard*width*2:]
		s.settle -= discard
		if len(m.body) == 0 {
			return nil
		}
	}
	var out []byte
	if s.format == 1 && flags == 0 && s.info.NativeRate == float64(s.info.SampleRate) {
		out = m.body
	} else {
		iq, err := spyDecodeIQ(m.body, s.format, flags)
		if err != nil {
			return err
		}
		out = s.resampler.process(iq)
	}
	s.pending = append(s.pending, out...)
	for len(s.pending) >= spyBlock*2 {
		// Remote decimators batch samples. Pace the expanded stream instead of
		// flooding the browser with many resampled blocks in one network burst.
		if s.nextSend.IsZero() || time.Since(s.nextSend) > 250*time.Millisecond {
			s.nextSend = time.Now()
		}
		if delay := time.Until(s.nextSend); delay > 0 {
			timer := time.NewTimer(delay)
			select {
			case <-timer.C:
			case <-s.ctx.Done():
				timer.Stop()
				return s.ctx.Err()
			}
		}
		s.nextSend = s.nextSend.Add(time.Duration(float64(time.Second) * spyBlock / float64(s.info.SampleRate)))
		packet := make([]byte, 16+spyBlock*2)
		copy(packet, "SIQ1")
		binary.LittleEndian.PutUint32(packet[4:], s.sequence)
		binary.LittleEndian.PutUint32(packet[8:], spyBlock)
		binary.LittleEndian.PutUint32(packet[12:], s.generation)
		copy(packet[16:], s.pending[:spyBlock*2])
		s.pending = s.pending[spyBlock*2:]
		s.sequence++
		ctx, cancel := context.WithTimeout(s.ctx, 3*time.Second)
		err := s.ws.Write(ctx, websocket.MessageBinary, packet)
		cancel()
		if err != nil {
			return err
		}
	}
	return nil
}

func isSpyFinite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }
