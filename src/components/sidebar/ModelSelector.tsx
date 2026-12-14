import { Check, ChevronDown, Cpu, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn, formatBytes } from '../../lib/utils/format'
import { resolveActiveModel, useOllamaStore } from '../../store/ollamaStore'
import { useSettingsStore } from '../../store/settingsStore'
import { CapabilityBadges } from '../ui/CapabilityBadges'

export function ModelSelector() {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const { models, status, refresh } = useOllamaStore()
  const { settings, update } = useSettingsStore()
  const active = resolveActiveModel(models, settings.selectedModel)
  const savedMissing = settings.selectedModel !== null && status === 'online' && !models.some((m) => m.name === settings.selectedModel)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-left text-sm transition-colors hover:bg-surface-2"
      >
        <Cpu size={16} className="shrink-0 text-accent" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] text-muted">Model</span>
          <span className="block truncate font-medium">{active?.name ?? (status === 'online' ? 'No models installed' : '—')}</span>
        </span>
        <ChevronDown size={16} className={cn('shrink-0 text-muted transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {savedMissing && (
        <p className="mt-1 px-1 text-[11px] text-warning">“{settings.selectedModel}” is no longer installed — using {active?.name ?? 'none'}.</p>
      )}

      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-border bg-surface shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-xs font-medium text-muted">Installed models</span>
            <button
              type="button"
              onClick={() => void refresh(settings.ollamaUrl)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-fg"
            >
              <RefreshCw size={12} aria-hidden="true" /> Refresh
            </button>
          </div>
          <ul role="listbox" aria-label="Models" className="max-h-80 overflow-y-auto p-1">
            {models.length === 0 && (
              <li className="px-3 py-4 text-center text-sm text-muted">
                {status === 'online' ? 'No models found. Pull one with `ollama pull`.' : 'Connect to Ollama to list models.'}
              </li>
            )}
            {models.map((m) => {
              const selected = m.name === active?.name
              return (
                <li key={m.name}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      update({ selectedModel: m.name })
                      setOpen(false)
                    }}
                    className={cn('flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left hover:bg-surface-2', selected && 'bg-surface-2')}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{m.name}</span>
                      <span className="mb-1 block text-[11px] text-muted">
                        {[m.parameterSize, m.quantization, formatBytes(m.sizeBytes)].filter(Boolean).join(' · ')}
                      </span>
                      <CapabilityBadges capabilities={m.capabilities} />
                    </span>
                    {selected && <Check size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
