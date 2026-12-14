import { createId } from '../utils/id'
import { MAX_IMAGE_DIMENSION, validateImage, type ImageMime } from './validate'

export interface ProcessedImage {
  id: string
  name: string
  mimeType: ImageMime
  size: number
  width: number
  height: number
  blob: Blob
}

export function fitWithin(width: number, height: number, max = MAX_IMAGE_DIMENSION): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= max) return { width, height }
  const scale = max / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

async function encode(bitmap: ImageBitmap, width: number, height: number, mimeType: ImageMime): Promise<Blob> {
  const quality = mimeType === 'image/png' ? undefined : 0.9
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas is not available')
    ctx.drawImage(bitmap, 0, 0, width, height)
    return canvas.convertToBlob({ type: mimeType, quality })
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  ctx.drawImage(bitmap, 0, 0, width, height)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), mimeType, quality))
}

/**
 * Validates (type sniffing + size), decodes (proves it's a real image) and
 * downscales very large images so requests stay fast on modest GPUs.
 */
export async function processImageFile(file: File): Promise<ProcessedImage> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const result = validateImage(file, head)
  if (!result.ok) throw new Error(result.reason)

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error(`${file.name} could not be decoded — the file may be corrupted.`)
  }
  try {
    const target = fitWithin(bitmap.width, bitmap.height)
    const resized = target.width !== bitmap.width || target.height !== bitmap.height
    const blob = resized ? await encode(bitmap, target.width, target.height, result.mimeType) : file.slice(0, file.size, result.mimeType)
    return {
      id: createId(),
      name: file.name || `image.${result.mimeType.split('/')[1]}`,
      mimeType: result.mimeType,
      size: blob.size,
      width: target.width,
      height: target.height,
      blob,
    }
  } finally {
    bitmap.close()
  }
}

/** Base64 without the data: prefix, as Ollama expects. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < buf.length; i += CHUNK) binary += String.fromCharCode(...buf.subarray(i, i + CHUNK))
  return btoa(binary)
}
