import { describe, expect, it } from 'vitest'
import { encodeWav, mixToMono, resampleLinear, rms } from '../src/lib/voice/audio/wav'

describe('PCM helpers', () => {
  it('encodes a valid 16-bit mono WAV header and samples', () => {
    const buf = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000)
    const v = new DataView(buf)
    const tag = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4))
    expect(tag(0)).toBe('RIFF')
    expect(tag(8)).toBe('WAVE')
    expect(tag(36)).toBe('data')
    expect(v.getUint32(4, true)).toBe(36 + 8)
    expect(v.getUint16(22, true)).toBe(1) // mono
    expect(v.getUint32(24, true)).toBe(16000)
    expect(v.getUint16(34, true)).toBe(16)
    expect([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 16383])
  })

  it('clamps out-of-range samples', () => {
    const v = new DataView(encodeWav(new Float32Array([2, -3]), 8000))
    expect(v.getInt16(44, true)).toBe(32767)
    expect(v.getInt16(46, true)).toBe(-32768)
  })

  it('resamples to the expected length and preserves a constant signal', () => {
    const input = new Float32Array(48000).fill(0.25)
    const out = resampleLinear(input, 48000, 16000)
    expect(out.length).toBe(16000)
    expect(out.every((x) => Math.abs(x - 0.25) < 1e-6)).toBe(true)
    expect(resampleLinear(input, 16000, 16000)).toBe(input)
  })

  it('mixes channels and measures level', () => {
    expect(Array.from(mixToMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5])
    expect(rms(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5)
    expect(rms(new Float32Array())).toBe(0)
  })
})
