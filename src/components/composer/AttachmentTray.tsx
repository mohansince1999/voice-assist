import { CircleAlert, LoaderCircle, X } from 'lucide-react'
import { formatBytes } from '../../lib/utils/format'

export interface PendingImageView {
  id: string
  name: string
  size: number
  width: number
  height: number
  previewUrl: string
}

interface Props {
  images: PendingImageView[]
  processing: number
  errors: string[]
  warning?: string
  onRemove: (id: string) => void
  onDismissErrors: () => void
}

export function AttachmentTray({ images, processing, errors, warning, onRemove, onDismissErrors }: Props) {
  if (!images.length && !processing && !errors.length) return null
  return (
    <div className="px-1 pt-1 pb-2">
      {(images.length > 0 || processing > 0) && (
        <ul className="flex flex-wrap gap-2" aria-label="Attached images">
          {images.map((img) => (
            <li key={img.id} className="group relative">
              <img
                src={img.previewUrl}
                alt={img.name}
                title={`${img.name} · ${img.width}×${img.height} · ${formatBytes(img.size)}`}
                className="h-16 w-16 rounded-xl border border-border object-cover"
              />
              <button
                type="button"
                onClick={() => onRemove(img.id)}
                aria-label={`Remove ${img.name}`}
                className="absolute -top-1.5 -right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-fg text-bg shadow"
              >
                <X size={12} strokeWidth={3} />
              </button>
            </li>
          ))}
          {Array.from({ length: processing }, (_, i) => (
            <li key={`p${i}`} className="flex h-16 w-16 items-center justify-center rounded-xl border border-border bg-surface-2">
              <LoaderCircle size={18} className="animate-spin text-muted" aria-label="Processing image" />
            </li>
          ))}
        </ul>
      )}
      {warning && images.length > 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-warning">
          <CircleAlert size={13} aria-hidden="true" /> {warning}
        </p>
      )}
      {errors.length > 0 && (
        <div role="alert" className="mt-2 flex items-start gap-2 rounded-lg bg-danger/5 px-2 py-1.5 text-xs text-danger">
          <CircleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <ul className="min-w-0 flex-1 space-y-0.5">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
          <button type="button" onClick={onDismissErrors} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
