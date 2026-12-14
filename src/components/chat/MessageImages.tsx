import { ImageOff } from 'lucide-react'
import { useState } from 'react'
import { useAttachmentUrl } from '../../hooks/useAttachmentUrl'
import type { AttachmentMeta } from '../../lib/chat/types'
import { cn } from '../../lib/utils/format'
import { Lightbox } from '../ui/Lightbox'

function Thumb({ meta, single }: { meta: AttachmentMeta; single: boolean }) {
  const { url, missing } = useAttachmentUrl(meta.id)
  const [open, setOpen] = useState(false)
  if (missing) {
    return (
      <div className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-2xl border border-border bg-surface-2 text-[10px] text-muted">
        <ImageOff size={18} aria-hidden="true" />
        Unavailable
      </div>
    )
  }
  return (
    <>
      <button
        type="button"
        onClick={() => url && setOpen(true)}
        aria-label={`Open ${meta.name}`}
        className={cn(
          'overflow-hidden rounded-2xl border border-border bg-surface-2 transition-opacity hover:opacity-90',
          single ? 'max-h-72 max-w-72' : 'h-32 w-32',
        )}
        style={single ? { aspectRatio: `${meta.width} / ${meta.height}` } : undefined}
      >
        {url ? <img src={url} alt={meta.name} className="h-full w-full object-cover" /> : <span className="block h-full w-full animate-pulse" />}
      </button>
      {open && url && <Lightbox src={url} alt={meta.name} onClose={() => setOpen(false)} />}
    </>
  )
}

export function MessageImages({ attachments }: { attachments: AttachmentMeta[] }) {
  return (
    <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
      {attachments.map((a) => (
        <Thumb key={a.id} meta={a} single={attachments.length === 1} />
      ))}
    </div>
  )
}
