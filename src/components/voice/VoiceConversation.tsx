import { Cloud, Hand, Lock, Mic, Square, Volume2, VolumeX, Waves, X } from 'lucide-react'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { resolveSttModel } from '../../lib/voice/stt'
import { SPEECH_LANGUAGE_LABEL, SPEECH_LANGUAGE_SHORT, type SpeechLanguage } from '../../lib/voice/types'
import { useActiveConversation, useActiveMessages } from '../../store/chatStore'
import { useConversationStore, type ConversationPhase } from '../../store/conversationStore'
import { resolveActiveModel, useOllamaStore } from '../../store/ollamaStore'
import { useSettingsStore } from '../../store/settingsStore'
import { cn } from '../../lib/utils/format'

const LANG_ORDER: SpeechLanguage[] = ['en', 'ta', 'tanglish']

function statusText(phase: ConversationPhase, ptt: boolean, heard: boolean): string {
  switch (phase) {
    case 'starting':
      return 'Starting microphone…'
    case 'listening':
      return ptt ? 'Listening — release to send' : heard ? 'Listening…' : 'Listening — go ahead'
    case 'transcribing':
      return 'Transcribing…'
    case 'thinking':
      return 'Thinking…'
    case 'responding':
      return 'Replying…'
    case 'speaking':
      return 'Speaking — tap to interrupt'
    default:
      return ptt ? 'Hold to talk' : 'Paused — tap to talk'
  }
}

function Orb({ phase, level }: { phase: ConversationPhase; level: number }) {
  const listening = phase === 'listening'
  const waiting = phase === 'transcribing' || phase === 'thinking' || phase === 'starting'
  const speaking = phase === 'speaking' || phase === 'responding'
  return (
    <span className="relative flex h-44 w-44 items-center justify-center" aria-hidden="true">
      {speaking && (
        <>
          <span className="mla-ripple absolute inset-4 rounded-full border-2 border-accent" />
          <span className="mla-ripple absolute inset-4 rounded-full border-2 border-accent" />
          <span className="mla-ripple absolute inset-4 rounded-full border-2 border-accent" />
        </>
      )}
      {waiting && <span className="mla-orb-ring absolute inset-1 rounded-full" />}
      <span
        className={cn('mla-orb flex h-36 w-36 items-center justify-center rounded-full text-white', phase === 'idle' && 'mla-orb-idle', waiting && 'mla-orb-wait')}
        style={listening ? { transform: `scale(${1 + Math.min(0.25, level * 0.6)})` } : undefined}
      >
        {speaking ? (
          <span className="mla-wave flex h-10 items-center gap-1.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={cn('w-1.5 rounded-full bg-white/90', i === 2 ? 'h-10' : i % 2 ? 'h-7' : 'h-4')} />
            ))}
          </span>
        ) : (
          <Mic size={44} strokeWidth={1.75} className={cn(listening ? 'opacity-100' : 'opacity-80')} />
        )}
      </span>
    </span>
  )
}

function Badge({ cloud, children, title }: { cloud?: boolean; children: ReactNode; title: string }) {
  return (
    <span
      title={title}
      className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', cloud ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success')}
    >
      {cloud ? <Cloud size={11} aria-hidden="true" /> : <Lock size={11} aria-hidden="true" />}
      {children}
    </span>
  )
}

/** Full-screen spoken conversation that shares the active chat's history. */
export function VoiceConversation() {
  const c = useConversationStore()
  const voice = useSettingsStore((s) => s.settings.voice)
  const selectedModel = useSettingsStore((s) => s.settings.selectedModel)
  const models = useOllamaStore((s) => s.models)
  const conversation = useActiveConversation()
  const messages = useActiveMessages()
  const ptt = voice.conversationMode === 'ptt'
  const captionsRef = useRef<HTMLDivElement>(null)
  const replying = c.phase === 'thinking' || c.phase === 'responding' || c.phase === 'speaking'

  // Last few turns as captions.
  const recent = useMemo(() => messages.filter((m) => m.content.trim() || m.status === 'pending').slice(-4), [messages])
  const lastLen = recent.at(-1)?.content.length
  useEffect(() => {
    const el = captionsRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [recent.length, lastLen, c.interim])

  // Speech recognition and replies on different models swap them in and out of GPU memory every turn.
  const sttModel = voice.sttEngine === 'ollama' ? resolveSttModel(models, voice.sttModel)?.name : null
  const chatModel = resolveActiveModel(models, selectedModel)?.name
  const swapWarning = sttModel && chatModel && sttModel !== chatModel ? `Speech uses ${sttModel} and replies use ${chatModel}, so each turn may reload a model.` : null

  // Keyboard: Space = talk (hold in push-to-talk), Esc = end.
  const store = useConversationStore
  useEffect(() => {
    const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        store.getState().end()
        return
      }
      if (e.code !== 'Space' || isTyping(e.target)) return
      e.preventDefault()
      if (e.repeat) return
      const s = store.getState()
      if (useSettingsStore.getState().settings.voice.conversationMode === 'ptt') s.pressTalk()
      else s.toggle()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isTyping(e.target)) return
      e.preventDefault()
      if (useSettingsStore.getState().settings.voice.conversationMode === 'ptt') store.getState().releaseTalk()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [store])

  const nextLang = LANG_ORDER[(LANG_ORDER.indexOf(voice.sttLanguage) + 1) % LANG_ORDER.length]
  const speechBadge = !voice.autoSpeak ? null : c.speechUnavailable ? (
    <Badge title={c.speechUnavailable}>Text replies</Badge>
  ) : voice.ttsAllowOnline ? (
    <Badge cloud title="Online voices may be used: reply text can be sent to the voice provider">Voice: online allowed</Badge>
  ) : (
    <Badge title="Replies are spoken by voices installed on this computer">Voice: offline</Badge>
  )

  return (
    <div role="dialog" aria-modal="true" aria-label="Voice conversation" className="fixed inset-0 z-50 flex flex-col bg-bg">
      <header className="flex h-14 shrink-0 items-center gap-2 px-4">
        <Waves size={18} className="text-accent" aria-hidden="true" />
        <div className="min-w-0">
          <h1 className="text-sm font-semibold">Voice chat</h1>
          <p className="truncate text-[11px] text-muted">{conversation?.title ?? 'New chat'} · shares this chat’s history</p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {c.privacy && (
            <Badge cloud={c.privacy === 'cloud'} title={c.privacy === 'cloud' ? 'Speech is recognised on the browser vendor’s servers' : 'Your voice stays on this computer'}>
              Mic: {c.privacy === 'cloud' ? 'cloud' : c.privacy === 'on-device' ? 'on-device' : 'local'}
            </Badge>
          )}
          {speechBadge}
          <button
            type="button"
            onClick={c.end}
            aria-label="End voice chat"
            title="End voice chat (Esc)"
            className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
          >
            <X size={18} />
          </button>
        </div>
      </header>

      <div ref={captionsRef} className="mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto px-6 py-4" aria-live="polite">
        {recent.length === 0 && !c.interim ? (
          <p className="mt-10 text-center text-sm text-muted">
            {ptt ? 'Hold the button or Space while you talk.' : 'Just start talking. A short pause ends your turn.'}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {recent.map((m) =>
              m.role === 'user' ? (
                <p key={m.id} className="self-end rounded-2xl rounded-br-md bg-user-bubble px-3.5 py-2 text-[15px] leading-6">
                  {m.content}
                </p>
              ) : (
                <p key={m.id} className={cn('text-[15px] leading-7 whitespace-pre-wrap', m.status === 'error' && 'text-danger')}>
                  {m.content || (m.status === 'error' ? m.error?.title : '…')}
                </p>
              ),
            )}
            {c.interim && c.phase === 'listening' && <p className="self-end rounded-2xl bg-user-bubble/60 px-3.5 py-2 text-[15px] leading-6 text-muted">{c.interim}</p>}
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-col items-center gap-3 px-4 pt-2 pb-6">
        <button
          type="button"
          aria-label={ptt ? 'Hold to talk' : replying ? 'Interrupt' : c.phase === 'listening' ? 'Finish speaking' : 'Start talking'}
          aria-pressed={c.phase === 'listening'}
          onClick={ptt ? undefined : c.toggle}
          onPointerDown={ptt ? (e) => (e.currentTarget.setPointerCapture(e.pointerId), c.pressTalk()) : undefined}
          onPointerUp={ptt ? c.releaseTalk : undefined}
          onPointerCancel={ptt ? c.releaseTalk : undefined}
          onKeyDown={(e) => e.key === ' ' && e.preventDefault()}
          disabled={c.phase === 'transcribing'}
          className="touch-none rounded-full select-none focus-visible:outline-offset-4 disabled:cursor-wait"
        >
          <Orb phase={c.phase} level={c.level} />
        </button>
        <p className="h-5 text-sm font-medium" role="status">
          {statusText(c.phase, ptt, c.heard)}
        </p>
        {(c.error || c.notice || c.speechUnavailable || swapWarning) && (
          <div className="max-w-md space-y-1 text-center text-xs">
            {c.error && (
              <p role="alert" className="text-danger">
                {c.error}
              </p>
            )}
            {!c.error && c.notice && <p className="text-muted">{c.notice}</p>}
            {c.speechUnavailable && <p className="text-warning">{c.speechUnavailable}</p>}
            {swapWarning && <p className="text-muted">{swapWarning}</p>}
          </div>
        )}

        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          <div role="radiogroup" aria-label="Talk mode" className="inline-flex rounded-full border border-border bg-surface p-0.5 text-xs">
            {(
              [
                { value: 'handsfree', label: 'Hands-free', Icon: Waves },
                { value: 'ptt', label: 'Push to talk', Icon: Hand },
              ] as const
            ).map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={voice.conversationMode === value}
                onClick={() => c.setMode(value)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-3 py-1.5 transition-colors',
                  voice.conversationMode === value ? 'bg-accent text-accent-fg' : 'text-muted hover:text-fg',
                )}
              >
                <Icon size={13} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => c.setLanguage(nextLang)}
            aria-label={`Speaking ${SPEECH_LANGUAGE_LABEL[voice.sttLanguage]}. Switch to ${SPEECH_LANGUAGE_LABEL[nextLang]}.`}
            title="Language you speak"
            className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-muted hover:text-fg"
          >
            {SPEECH_LANGUAGE_SHORT[voice.sttLanguage]}
          </button>
          <button
            type="button"
            onClick={() => c.setAutoSpeak(!voice.autoSpeak)}
            aria-pressed={voice.autoSpeak}
            aria-label={voice.autoSpeak ? 'Mute spoken replies' : 'Speak replies'}
            title={voice.autoSpeak ? 'Mute spoken replies' : 'Speak replies'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface text-muted hover:text-fg"
          >
            {voice.autoSpeak ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
          {replying && (
            <button
              type="button"
              onClick={() => c.interrupt(false)}
              aria-label="Stop reply"
              title="Stop the reply"
              className="inline-flex h-8 items-center gap-1 rounded-full bg-fg px-3 text-xs font-medium text-bg"
            >
              <Square size={11} fill="currentColor" aria-hidden="true" /> Stop
            </button>
          )}
        </div>
        <p className="text-[11px] text-muted">
          {ptt ? 'Hold Space to talk' : 'Space to talk or interrupt'} · Esc to end{voice.bargeIn && !ptt ? ' · Speak to interrupt (use headphones)' : ''}
        </p>
      </div>
    </div>
  )
}
