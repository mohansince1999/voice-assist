export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp'

export const ACCEPTED_IMAGE_TYPES: Record<ImageMime, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
}

/** For <input accept>. */
export const ACCEPT_ATTRIBUTE = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const MAX_IMAGES_PER_MESSAGE = 4
/** Longest edge after resizing; larger images are downscaled before sending. */
export const MAX_IMAGE_DIMENSION = 2048

/** Detects the real format from the file's first bytes (never trust the extension alone). */
export function sniffImageType(head: Uint8Array): ImageMime | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg'
  if (head.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b)) return 'image/png'
  if (
    head.length >= 12 &&
    String.fromCharCode(head[0], head[1], head[2], head[3]) === 'RIFF' &&
    String.fromCharCode(head[8], head[9], head[10], head[11]) === 'WEBP'
  ) {
    return 'image/webp'
  }
  return null
}

export type ValidationResult = { ok: true; mimeType: ImageMime } | { ok: false; reason: string }

export function validateImage(file: { name: string; size: number; type: string }, head: Uint8Array): ValidationResult {
  const ext = file.name.toLowerCase().split('.').pop() ?? ''
  const allowedExt = Object.values(ACCEPTED_IMAGE_TYPES).flat()
  if (file.size === 0) return { ok: false, reason: `${file.name} is empty.` }
  if (file.size > MAX_IMAGE_BYTES) {
    return { ok: false, reason: `${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MB — the limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.` }
  }
  const sniffed = sniffImageType(head)
  if (!sniffed) {
    return {
      ok: false,
      reason: allowedExt.includes(ext) || file.type.startsWith('image/')
        ? `${file.name} is not a valid JPG, PNG or WEBP image.`
        : `${file.name}: only JPG, JPEG, PNG and WEBP images are supported.`,
    }
  }
  // Pasted images often have generic names like "image.png"; trust content over a mismatched name.
  return { ok: true, mimeType: sniffed }
}
