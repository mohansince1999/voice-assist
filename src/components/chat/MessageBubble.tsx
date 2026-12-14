import { Bot, Brain, ChevronRight, CircleAlert, Mic, Pause, Pencil, Play, RefreshCw, Route as RouteIcon, ScanText, Square, Volume2 } from 'lucide-react'
import { lazy, memo, Suspense, useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '../../lib/chat/types'
import { INTENT_LABEL } from '../../lib/router/intents'
import { isSubmitKey } from '../../lib/utils/keys'
import { cn, formatTime } from '../../lib/utils/format'
import { useSettingsStore } from '../../store/settingsStore'
import { useVoiceStore } from '../../store/voiceStore'
import { CopyButton } from './CopyButton'
import { MessageImages } from './MessageImages'

// Markdown + syntax highlighting is the heaviest dependency; load it as its own chunk.
const Markdown = lazy(() => import('./Markdown').then((m) => ({ default: m.Markdown })))

function RichText({ text }: { text: string }) {
  return (
    <Suspense fallback={<div className="text-[15px] leading-7 break-words whitespace-pre-wrap">{text}</div>}>
      <Markdown text={text} />
    </Suspense>
  )
}

interface Props {
  message: ChatMessage
  /** Last assistant message of the conversation (regenerate target). */
  isLastAssistant?: boolean
  busy: boolean
  loadingModel?: string | null
  onRegenerate?: () => void
  onEdit?: (id: string, text: string) => void
}

function TypingDots({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 py-2 text-sm text-muted" role="status">
      <span className="inline-flex gap-1" aria-hidden="true">
        <span className="mla-dot h-1.5 w-1.5 rounded-full bg-muted" />
        <span className="mla-dot h-1.5 w-1.5 rounded-full bg-muted" />
        <span className="mla-dot h-1.5 w-1.5 rounded-full bg-muted" />
      </span>
      <span className={label ? undefined : 'sr-only'}>{label ?? 'Waiting for response'}</span>
    </span>
  )
}

function Timestamp({ ts, edited }: { ts: number; edited?: boolean }) {
  return (
    <time className="text-[11px] text-muted" dateTime={new Date(ts).toISOString()} title={new Date(ts).toLocaleString()}>
      {formatTime(ts)}
      {edited && ' · edited'}
    </time>
  )
}

function ThinkingBlock({ thinking, ms, live }: { thinking: string; ms?: number; live: boolean }) {
  const label = live && ms === undefined ? 'Thinking…' : `Thought for ${Math.max(1, Math.round((ms ?? 0) / 1000))}s`
  return (
    <details className="group/think mb-2 rounded-xl border border-border bg-surface-2/40 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-1.5 text-muted select-none hover:text-fg">
        <Brain size={14} aria-hidden="true" />
        <span className={cn(live && ms === undefined && 'animate-pulse')}>{label}</span>
        <ChevronRight size={14} className="transition-transform group-open/think:rotate-90" aria-hidden="true" />
      </summary>
      <div className="border-t border-border px-3 py-2 text-[13px] leading-6 whitespace-pre-wrap text-muted">{thinking}</div>
    </details>
  )
}

function ExtractedBlock({ extracted }: { extracted: NonNullable<ChatMessage['extracted']> }) {
  return (
    <details open className="group/ext mb-2 rounded-xl border border-border bg-surface-2/40 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-1.5 text-muted select-none hover:text-fg">
        <ScanText size={14} aria-hidden="true" />
        <span className={cn(!extracted.done && 'animate-pulse')}>
          {extracted.done ? `Text found in image · ${extracted.model}` : `Reading text · ${extracted.model}`}
        </span>
        <ChevronRight size={14} className="transition-transform group-open/ext:rotate-90" aria-hidden="true" />
        {extracted.done && extracted.text && (
          <span className="ml-auto" onClick={(e) => e.stopPropagation()}>
            <CopyButton text={extracted.text} label="Copy extracted text" className="h-6 w-6 justify-center" />
          </span>
        )}
      </summary>
      {extracted.text && <div className="border-t border-border px-3 py-2 text-[14px] leading-6 whitespace-pre-wrap">{extracted.text}</div>}
      {extracted.done && extracted.text && (
        <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
          Check this text against the image — small models can misread characters, which changes the translation. To fix it, copy, correct and send
          “Translate to English: …”.
        </p>
      )}
    </details>
  )
}

function UserMessage({ message, busy, onEdit }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.content)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!editing || !ref.current) return
    const el = ref.current
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`
  }, [draft, editing])

  if (editing) {
    const canSubmit = (draft.trim() || message.attachments?.length) && !busy
    const submit = () => {
      if (!canSubmit) return
      setEditing(false)
      onEdit?.(message.id, draft)
    }
    return (
      <div className="flex flex-col items-end gap-1" data-role="user">
        {message.attachments?.length ? <MessageImages attachments={message.attachments} /> : null}
        <div className="w-full max-w-[85%] rounded-3xl border border-accent/50 bg-surface p-3">
          <textarea
            ref={ref}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false)
              else if (isSubmitKey(e)) {
                e.preventDefault()
                submit()
              }
            }}
            aria-label="Edit message"
            className="w-full resize-none bg-transparent px-1 text-[15px] leading-7 outline-none focus-visible:outline-none"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-muted">Later messages will be replaced.</span>
            <button type="button" onClick={() => setEditing(false)} className="rounded-full px-3 py-1.5 text-sm hover:bg-surface-2">
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg disabled:opacity-50"
            >
              Send
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="group flex flex-col items-end gap-1" data-role="user">
      {message.attachments?.length ? <MessageImages attachments={message.attachments} /> : null}
      {message.content && (
        <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-user-bubble px-4 py-2.5 text-[15px] leading-7 break-words whitespace-pre-wrap">
          {message.content}
        </div>
      )}
      <div className="flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        {message.via === 'voice' && (
          <span className="inline-flex items-center gap-0.5 text-[11px] text-muted" title="Spoken in a voice chat">
            <Mic size={11} aria-hidden="true" /> Spoken ·
          </span>
        )}
        <Timestamp ts={message.createdAt} edited={!!message.editedAt} />
        {message.content && <CopyButton text={message.content} label="Copy message" className="h-7 w-7 justify-center" />}
        {onEdit && (
          <button
            type="button"
            onClick={() => {
              setDraft(message.content)
              setEditing(true)
            }}
            disabled={busy}
            aria-label="Edit message"
            title="Edit and resend"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:text-fg disabled:opacity-40"
          >
            <Pencil size={14} />
          </button>
        )}
      </div>
    </div>
  )
}

const actionBtn = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:text-fg disabled:opacity-40'

function ReadAloud({ message }: { message: ChatMessage }) {
  const { speakingId, playerState, speak, pause, resume, stop, notice, noticeId } = useVoiceStore()
  const voice = useSettingsStore((s) => s.settings.voice)
  const supported = useVoiceStore((s) => s.supported)
  if (!supported || !message.content.trim()) return null
  const active = speakingId === message.id
  if (!active) {
    return (
      <>
        <button type="button" onClick={() => void speak(message.id, message.content, voice)} aria-label="Read aloud" title="Read aloud" className={actionBtn}>
          <Volume2 size={14} />
        </button>
        {notice && noticeId === message.id && (
          <span role="status" className="max-w-72 truncate text-[11px] text-warning" title={notice}>
            {notice}
          </span>
        )}
      </>
    )
  }
  return (
    <span className="inline-flex items-center rounded-md bg-surface-2" role="group" aria-label="Playback">
      {playerState === 'paused' ? (
        <button type="button" onClick={resume} aria-label="Resume reading" title="Resume" className={actionBtn}>
          <Play size={14} />
        </button>
      ) : (
        <button type="button" onClick={pause} aria-label="Pause reading" title="Pause" className={cn(actionBtn, 'text-accent')}>
          <Pause size={14} />
        </button>
      )}
      <button type="button" onClick={stop} aria-label="Stop reading" title="Stop" className={actionBtn}>
        <Square size={12} />
      </button>
      {notice && noticeId === message.id && (
        <span className="max-w-64 truncate px-1 text-[11px] text-warning" title={notice}>
          {notice}
        </span>
      )}
    </span>
  )
}

function AssistantMessage({ message, isLastAssistant, busy, loadingModel, onRegenerate }: Props) {
  const live = message.status === 'pending' || message.status === 'streaming'
  const showActions = !live
  const tps = message.stats?.tokensPerSecond

  return (
    <div className="group flex gap-3" data-role="assistant">
      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-accent">
        <Bot size={15} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        {message.routeNote && (
          <p className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] text-muted">
            <RouteIcon size={11} aria-hidden="true" />
            {message.intent && <span className="font-medium">{INTENT_LABEL[message.intent]}</span>}
            <span>· {message.routeNote}</span>
          </p>
        )}
        {message.thinking && <ThinkingBlock thinking={message.thinking} ms={message.thinkingMs} live={live} />}
        {message.extracted && <ExtractedBlock extracted={message.extracted} />}
        {live && !message.content && !message.thinking && (
          <TypingDots label={loadingModel ? `Loading ${loadingModel} into memory…` : (message.phase ?? undefined)} />
        )}
        {message.content && (
          <div className={cn(message.status === 'streaming' && 'mla-streaming')}>
            <RichText text={message.content} />
          </div>
        )}
        {message.status === 'stopped' && <p className="mt-1 text-xs text-muted italic">{message.content ? 'Stopped' : 'Stopped before any output.'}</p>}
        {message.status === 'error' && message.error && (
          <div role="alert" className="mt-1 flex gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm">
            <CircleAlert size={16} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-medium text-danger">{message.error.title}</p>
              <p className="break-words text-muted">{message.error.detail}</p>
            </div>
          </div>
        )}
        {showActions && (
          <div
            className={cn(
              'mt-1.5 flex items-center gap-1 transition-opacity',
              isLastAssistant ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
            )}
          >
            {message.content && <CopyButton text={message.content} label="Copy response" className="h-7 w-7 justify-center" />}
            {message.status !== 'error' && <ReadAloud message={message} />}
            {isLastAssistant && onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                disabled={busy}
                aria-label="Regenerate response"
                title="Regenerate"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:text-fg disabled:opacity-40"
              >
                <RefreshCw size={14} />
              </button>
            )}
            <span className="ml-1 flex items-center gap-1.5 text-[11px] text-muted">
              <Timestamp ts={message.createdAt} />
              {message.model && <span>· {message.model}</span>}
              {tps && <span title={`${message.stats?.evalCount ?? 0} tokens`}>· {tps.toFixed(1)} tok/s</span>}
              {message.omitted ? (
                <span className="text-warning" title="The conversation is longer than the context window (Settings → Generation), so the oldest messages were not sent with this request.">
                  · {message.omitted} older message{message.omitted === 1 ? '' : 's'} not sent (context limit)
                </span>
              ) : null}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Memoised: while a reply streams, only the changed message re-renders
 * (re-parsing markdown for the whole history on every update is costly).
 * Unchanged messages keep the same object identity in the store.
 */
export const MessageBubble = memo(function MessageBubble(props: Props) {
  return props.message.role === 'user' ? <UserMessage {...props} /> : <AssistantMessage {...props} />
})
