import { useCallback, useEffect, useRef, useState } from 'react'
import { processImageFile, type ProcessedImage } from '../lib/images/process'
import { MAX_IMAGES_PER_MESSAGE } from '../lib/images/validate'
import { primeAttachmentCaches } from '../lib/storage/attachments'

export type PendingImage = ProcessedImage & { previewUrl: string }

/** Images attached in the composer but not yet sent. */
export function usePendingImages(process: (f: File) => Promise<ProcessedImage> = processImageFile) {
  const [images, setImages] = useState<PendingImage[]>([])
  const [processing, setProcessing] = useState(0)
  const [errors, setErrors] = useState<string[]>([])
  const countRef = useRef(0)
  const imagesRef = useRef<PendingImage[]>([])
  useEffect(() => {
    imagesRef.current = images
  }, [images])

  // Revoke preview URLs that were never sent when unmounting.
  useEffect(() => () => imagesRef.current.forEach((i) => URL.revokeObjectURL(i.previewUrl)), [])

  const add = useCallback(
    async (files: File[]) => {
      setErrors([])
      const room = MAX_IMAGES_PER_MESSAGE - countRef.current
      const accepted = files.slice(0, Math.max(0, room))
      const errs: string[] = []
      if (files.length > accepted.length) errs.push(`You can attach up to ${MAX_IMAGES_PER_MESSAGE} images per message.`)
      countRef.current += accepted.length
      setProcessing((p) => p + accepted.length)
      await Promise.all(
        accepted.map(async (file) => {
          try {
            const img = await process(file)
            setImages((prev) => [...prev, { ...img, previewUrl: URL.createObjectURL(img.blob) }])
          } catch (err) {
            countRef.current -= 1
            errs.push(err instanceof Error ? err.message : `${file.name} could not be added.`)
          } finally {
            setProcessing((p) => p - 1)
          }
        }),
      )
      if (errs.length) setErrors(errs)
    },
    [process],
  )

  const remove = useCallback((id: string) => {
    setImages((prev) => {
      const img = prev.find((i) => i.id === id)
      if (img) URL.revokeObjectURL(img.previewUrl)
      return prev.filter((i) => i.id !== id)
    })
    countRef.current -= 1
  }, [])

  /** Hands the images to the caller (e.g. on send) and clears the tray; preview URLs are reused for display. */
  const take = useCallback((): ProcessedImage[] => {
    const taken = imagesRef.current
    taken.forEach((img) => primeAttachmentCaches(img, img.previewUrl))
    setImages([])
    setErrors([])
    countRef.current = 0
    return taken.map(({ previewUrl: _u, ...img }) => img)
  }, [])

  return { images, processing, errors, add, remove, take, dismissErrors: () => setErrors([]) }
}
