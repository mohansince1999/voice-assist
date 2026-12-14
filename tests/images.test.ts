import { describe, expect, it } from 'vitest'
import { blobToBase64, fitWithin } from '../src/lib/images/process'
import { MAX_IMAGE_BYTES, sniffImageType, validateImage } from '../src/lib/images/validate'
import { JPEG_HEAD, PNG_HEAD, WEBP_HEAD } from './helpers'

const head = (bytes: number[]) => new Uint8Array(bytes)

describe('sniffImageType', () => {
  it('detects JPEG, PNG and WEBP by magic bytes', () => {
    expect(sniffImageType(head(JPEG_HEAD))).toBe('image/jpeg')
    expect(sniffImageType(head(PNG_HEAD))).toBe('image/png')
    expect(sniffImageType(head(WEBP_HEAD))).toBe('image/webp')
  })
  it('rejects other formats', () => {
    expect(sniffImageType(head([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBeNull() // GIF
    expect(sniffImageType(head([0x25, 0x50, 0x44, 0x46]))).toBeNull() // PDF
    expect(sniffImageType(head([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]))).toBeNull() // WAV (RIFF but not WEBP)
    expect(sniffImageType(head([]))).toBeNull()
  })
})

describe('validateImage', () => {
  const file = (name: string, size = 1000, type = 'image/png') => ({ name, size, type })
  it('accepts supported images and trusts content over the extension', () => {
    expect(validateImage(file('photo.jpg', 1000, 'image/jpeg'), head(JPEG_HEAD))).toEqual({ ok: true, mimeType: 'image/jpeg' })
    expect(validateImage(file('image.png'), head(WEBP_HEAD))).toEqual({ ok: true, mimeType: 'image/webp' })
  })
  it('rejects disguised, unsupported, empty and oversized files', () => {
    expect(validateImage(file('evil.png'), head([0x3c, 0x73, 0x76, 0x67]))).toMatchObject({ ok: false, reason: expect.stringMatching(/not a valid/) })
    expect(validateImage(file('anim.gif', 1000, 'image/gif'), head([0x47, 0x49, 0x46, 0x38]))).toMatchObject({ ok: false })
    expect(validateImage(file('doc.pdf', 1000, 'application/pdf'), head([0x25, 0x50]))).toMatchObject({ ok: false, reason: expect.stringMatching(/only JPG/) })
    expect(validateImage(file('empty.png', 0), head(PNG_HEAD))).toMatchObject({ ok: false, reason: expect.stringMatching(/empty/) })
    expect(validateImage(file('huge.png', MAX_IMAGE_BYTES + 1), head(PNG_HEAD))).toMatchObject({ ok: false, reason: expect.stringMatching(/limit is 20 MB/) })
  })
})

describe('fitWithin', () => {
  it('keeps small images and scales large ones preserving aspect ratio', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(4096, 2048)).toEqual({ width: 2048, height: 1024 })
    expect(fitWithin(1000, 3000, 1500)).toEqual({ width: 500, height: 1500 })
  })
})

describe('blobToBase64', () => {
  it('encodes without a data: prefix, including large blobs', async () => {
    expect(await blobToBase64(new Blob([new Uint8Array([104, 105])]))).toBe('aGk=')
    const big = new Uint8Array(100_000).map((_, i) => i % 256)
    const b64 = await blobToBase64(new Blob([big]))
    expect(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))).toEqual(big)
  })
})
