package main

import (
	"encoding/binary"
	"math"
	"testing"
)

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
