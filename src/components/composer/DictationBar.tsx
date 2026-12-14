import { Check, Cloud, LoaderCircle, Lock, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Dictation } from '../../hooks/useDictation'
import { MAX_RECORDING_MS } from '../../lib/voice/audio/recorder'

function Level({ level }: { level: number }) {
  // Five bars that react to microphone level.
  return (
    <span className="flex h-5 items-center gap-0.5" aria-hidden="true">
      {[0.15, 0.35, 0.55, 0.35, 0.15].map((w, i) => (
        <span key={i} className="w-1 rounded-full bg-danger transition-[height] duration-75" style={{ height: `${Math.max(4, Math.min(20, 4 + level * 40 * (1 - Math.abs(w - 0.35))))}px` }} />
      ))}
    </span>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((now - since) / 1000))
  const left = Math.max(0, Math.ceil((MAX_RECORDING_MS - (now - since)) / 1000))
  return (
    <span className="font-mono text-xs text-muted tabular-nums" title={`${left}s left`}>
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </span>
  )
}

export function DictationBar({ dictation }: { dictation: Dictation }) {
  const { state, level, interim, privacy, startedAt, stop, cancel } = dictation
  const transcribing = state === 'transcribing'
  return (
    <div className="flex items-center gap-3 px-2 py-1.5" role="status" aria-live="polite">
      {transcribing || state === 'starting' ? (
        <LoaderCircle size={18} className="animate-spin text-accent" aria-hidden="true" />
      ) : (
        <span className="relative flex h-3 w-3" aria-hidden="true">
          <span className="absolute inset-0 animate-ping rounded-full bg-danger opacity-60 motion-reduce:hidden" />
          <span className="relative h-3 w-3 rounded-full bg-danger" />
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-sm">
        {transcribing ? 'Transcribing…' : state === 'starting' ? 'Starting microphone…' : interim ? <span className="text-fg">{interim}</span> : <span className="text-muted">Listening…</span>}
      </span>
      {state === 'listening' && <Level level={level} />}
      {state === 'listening' && startedAt && <Elapsed since={startedAt} />}
      {privacy && (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${privacy === 'cloud' ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success'}`}
          title={privacy === 'cloud' ? 'Audio is processed by the browser vendor’s servers' : 'Audio stays on this computer'}
        >
          {privacy === 'cloud' ? <Cloud size={10} /> : <Lock size={10} />}
          {privacy === 'cloud' ? 'Cloud' : privacy === 'on-device' ? 'On-device' : 'Local'}
        </span>
      )}
      <button type="button" onClick={cancel} aria-label="Cancel dictation" title="Cancel" className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg">
        <X size={16} />
      </button>
      <button
        type="button"
        onClick={() => void stop()}
        disabled={state !== 'listening'}
        aria-label="Finish dictation"
        title="Done"
        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-fg text-bg disabled:opacity-40"
      >
        <Check size={16} strokeWidth={3} />
      </button>
    </div>
  )
}
