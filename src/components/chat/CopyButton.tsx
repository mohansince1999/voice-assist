import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { copyText } from '../../lib/utils/clipboard'
import { cn } from '../../lib/utils/format'

export function CopyButton({ text, label = 'Copy', className, showLabel = false }: { text: string; label?: string; className?: string; showLabel?: boolean }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])

  return (
    <button
      type="button"
      onClick={async () => setCopied(await copyText(text))}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      className={cn('inline-flex items-center gap-1 rounded-md text-muted transition-colors hover:text-fg', className)}
    >
      {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
      {showLabel && <span className="text-xs">{copied ? 'Copied' : label}</span>}
    </button>
  )
}
