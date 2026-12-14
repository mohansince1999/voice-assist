import { useEffect, useState } from 'react'
import { getAttachmentUrl, getCachedAttachmentUrl } from '../lib/storage/attachments'

/** Object URL for a stored attachment (null while loading / if missing). */
export function useAttachmentUrl(id: string): { url: string | null; missing: boolean } {
  const [state, setState] = useState<{ id: string; url: string | null; missing: boolean }>(() => {
    const cached = getCachedAttachmentUrl(id)
    return { id, url: cached ?? null, missing: false }
  })
  const current = state.id === id ? state : { id, url: getCachedAttachmentUrl(id) ?? null, missing: false }

  useEffect(() => {
    if (current.url) return
    let cancelled = false
    getAttachmentUrl(id)
      .then((url) => !cancelled && setState({ id, url, missing: !url }))
      .catch(() => !cancelled && setState({ id, url: null, missing: true }))
    return () => {
      cancelled = true
    }
  }, [id, current.url])

  return { url: current.url, missing: current.missing }
}
