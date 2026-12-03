package main

import (
	"encoding/binary"
	"errors"
	"math"
)

func spyDecodeIQ(data []byte, format, flags uint32) ([]complex64, error) {
	width := []int{0, 1, 2, 3, 4}[format]
	iq := make([]complex64, len(data)/(2*width))
	scale := float32(math.Pow(10, -float64(flags)/20))
	if format == 4 {
		scale = float32(math.Pow(10, float64(flags)/20))
	}
	value := func(b []byte) (float32, error) {
		switch format {
		case 1:
			return (float32(b[0]) - 128) / 128, nil
		case 2:
			return float32(int16(binary.LittleEndian.Uint16(b))) / 32768, nil
		case 3:
			n := int32(b[0]) | int32(b[1])<<8 | int32(b[2])<<16
			n = n << 8 >> 8
			return float32(n) / 8388608, nil
		default:
			v := math.Float32frombits(binary.LittleEndian.Uint32(b))
			if math.IsNaN(float64(v)) || math.IsInf(float64(v), 0) {
				return 0, errors.New("SpyServer sent non-finite IQ samples.")
			}
			return v, nil
		}
	}
	for i := range iq {
		re, err := value(data[i*2*width:])
		if err != nil {
			return nil, err
		}
		im, err := value(data[(i*2+1)*width:])
		if err != nil {
			return nil, err
		}
		iq[i] = complex(re*scale, im*scale)
	}
	return iq, nil
}
func spyByte(v float32) byte {
	return byte(math.Max(0, math.Min(255, math.Round(float64(v)*128+127.5))))
}

// A persistent polyphase windowed-sinc resampler. Its history and fractional
// clock survive TCP message boundaries; a retune creates a fresh instance.
type spyResampler struct {
	step                          float64
	clock, increment, denominator uint64
	taps                          [256][48]float32
	buffer                        []complex64
}

func newSpyResampler(input, output float64) *spyResampler {
	r := &spyResampler{step: input / output, increment: uint64(math.Round(input * 65536)), denominator: uint64(output * 65536)}
	r.clock = 23 * r.denominator
	if input == output {
		return r
	}
	cutoff := .94 * math.Min(1, output/input)
	for phase := 0; phase < 256; phase++ {
		sum := 0.
		for j := 0; j < 48; j++ {
			x := float64(j-23) - float64(phase)/256
			v := cutoff
			if math.Abs(x) > 1e-10 {
				v = math.Sin(math.Pi*cutoff*x) / (math.Pi * x)
			}
			v *= .42 - .5*math.Cos(2*math.Pi*float64(j)/47) + .08*math.Cos(4*math.Pi*float64(j)/47)
			r.taps[phase][j] = float32(v)
			sum += v
		}
		for j := range r.taps[phase] {
			r.taps[phase][j] /= float32(sum)
		}
	}
	return r
}
func (r *spyResampler) process(iq []complex64) []byte {
	if r.step == 1 {
		out := make([]byte, len(iq)*2)
		for i, z := range iq {
			out[i*2] = spyByte(real(z))
			out[i*2+1] = spyByte(imag(z))
		}
		return out
	}
	r.buffer = append(r.buffer, iq...)
	out := make([]byte, 0, int(float64(len(iq))/r.step+2)*2)
	for int(r.clock/r.denominator)+24 < len(r.buffer) {
		index := int(r.clock / r.denominator)
		phase := int((r.clock % r.denominator) * 256 / r.denominator)
		var re, im float32
		for j, tap := range r.taps[phase] {
			z := r.buffer[index-23+j]
			re += real(z) * tap
			im += imag(z) * tap
		}
		out = append(out, spyByte(re), spyByte(im))
		r.clock += r.increment
	}
	drop := max(0, int(r.clock/r.denominator)-23)
	if drop > 0 {
		copy(r.buffer, r.buffer[drop:])
		r.buffer = r.buffer[:len(r.buffer)-drop]
		r.clock -= uint64(drop) * r.denominator
	}
	return out
}
