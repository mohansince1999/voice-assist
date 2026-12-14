import type { AttachmentMeta } from '../chat/types'
import { blobToBase64, type ProcessedImage } from '../images/process'
import { getDb } from './db'

const urlCache = new Map<string, string>()
const base64Cache = new Map<string, string>()

export function toMeta(img: ProcessedImage): AttachmentMeta {
  return { id: img.id, name: img.name, mimeType: img.mimeType, size: img.size, width: img.width, height: img.height }
}

export async function saveAttachments(conversationId: string, messageId: string, images: ProcessedImage[]): Promise<void> {
  if (!images.length) return
  const db = await getDb()
  const tx = db.transaction('attachments', 'readwrite')
  const now = Date.now()
  await Promise.all(
    images.map((img) =>
      tx.store.put({ id: img.id, conversationId, messageId, mimeType: img.mimeType, name: img.name, size: img.size, blob: img.blob, createdAt: now }),
    ),
  )
  await tx.done
}

export async function getAttachmentBlob(id: string): Promise<Blob | null> {
  const db = await getDb()
  return (await db.get('attachments', id))?.blob ?? null
}

/** Object URL for display; cached for the page lifetime. */
export async function getAttachmentUrl(id: string): Promise<string | null> {
  const cached = urlCache.get(id)
  if (cached) return cached
  const blob = await getAttachmentBlob(id)
  if (!blob) return null
  const url = URL.createObjectURL(blob)
  urlCache.set(id, url)
  return url
}

/** Seed caches right after sending so the bubble shows instantly without a DB round trip. */
export function primeAttachmentCaches(img: ProcessedImage, previewUrl?: string): void {
  if (previewUrl) urlCache.set(img.id, previewUrl)
}

export function getCachedAttachmentUrl(id: string): string | undefined {
  return urlCache.get(id)
}

/** Base64 (no data: prefix) for Ollama, cached in memory. */
export async function getAttachmentBase64(id: string, fallback?: Blob): Promise<string | null> {
  const cached = base64Cache.get(id)
  if (cached) return cached
  const blob = fallback ?? (await getAttachmentBlob(id))
  if (!blob) return null
  const b64 = await blobToBase64(blob)
  base64Cache.set(id, b64)
  return b64
}

export function forgetAttachments(ids: string[]): void {
  for (const id of ids) {
    const url = urlCache.get(id)
    if (url) URL.revokeObjectURL(url)
    urlCache.delete(id)
    base64Cache.delete(id)
  }
}

export function forgetAllAttachments(): void {
  forgetAttachments([...urlCache.keys(), ...base64Cache.keys()])
}
