import { ArrowUp, AudioLines, CircleAlert, ImagePlus, Mic, Square, X } from 'lucide-react'
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import type { Dictation } from '../../hooks/useDictation'
import { SPEECH_LANGUAGE_LABEL, SPEECH_LANGUAGE_SHORT, type SpeechLanguage } from '../../lib/voice/types'
import { DictationBar } from './DictationBar'
import { ACCEPT_ATTRIBUTE } from '../../lib/images/validate'
import { cn } from '../../lib/utils/format'
import { isSubmitKey } from '../../lib/utils/keys'

export interface ComposerHandle {
  /** Appends text (e.g. a transcript) to the draft and focuses the input. */
  insert: (text: string) => void
  focus: () => void
}

interface Props {
  onSend: (text: string) => void
  onStop: () => void
  busy: boolean
  disabled?: boolean
  disabledReason?: string
  placeholder?: string
  /** Reports the draft so the parent can preview routing. */
  onDraftChange?: (text: string) => void
  /** Rendered above the input (e.g. route preview). */
  banner?: ReactNode
  /** Rendered inside the input box, above the textarea (attachment tray). */
  attachments?: ReactNode
  /** Number of images attached; lets the user send an image without text. */
  attachmentCount?: number
  /** Images picked via button or pasted. Omit to hide the attach button. */
  onFiles?: (files: File[]) => void
  handleRef?: Ref<ComposerHandle>
  /** Voice input; omit to hide the microphone. */
  dictation?: Dictation
  voiceLanguage?: SpeechLanguage
  onCycleLanguage?: () => void
  /** Opens the voice conversation; shown in place of Send while the draft is empty. */
  onVoiceChat?: () => void
}

const MAX_HEIGHT = 220

export function Composer({
  onSend,
  onStop,
  busy,
  disabled,
  disabledReason,
  placeholder = 'Message My Local AI',
  onDraftChange,
  banner,
  attachments,
  attachmentCount = 0,
  onFiles,
  handleRef,
  dictation,
  voiceLanguage = 'en',
  onCycleLanguage,
  onVoiceChat,
}: Props) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const dictating = !!dictation && dictation.state !== 'idle'
  const canSend = !disabled && !busy && !dictating && (text.trim().length > 0 || attachmentCount > 0)

  useImperativeHandle(
    handleRef,
    () => ({
      insert: (t: string) => {
        setText((prev) => {
          const next = prev.trim() ? `${prev.replace(/\s+$/, '')} ${t}` : t
          onDraftChange?.(next)
          return next
        })
        requestAnimationFrame(() => {
          const el = ref.current
          if (!el) return
          el.focus()
          el.setSelectionRange(el.value.length, el.value.length)
        })
      },
      focus: () => ref.current?.focus(),
    }),
    [onDraftChange],
  )

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`
  }, [text])

  const submit = () => {
    if (!canSend) return
    onSend(text)
    setText('')
    onDraftChange?.('')
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="mx-auto w-full max-w-3xl"
    >
      {banner}
      <div className="rounded-3xl border border-border bg-surface p-2 shadow-sm transition-colors focus-within:border-accent/60">
        {attachments}
        {dictating && dictation && <DictationBar dictation={dictation} />}
        <div className={cn('flex items-end gap-1', dictating && 'hidden')}>
          {onFiles && (
            <>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Attach images"
                title="Attach images (JPG, PNG, WEBP)"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <ImagePlus size={19} />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept={ACCEPT_ATTRIBUTE}
                multiple
                hidden
                data-testid="image-input"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  if (files.length) onFiles(files)
                }}
              />
            </>
          )}
          {dictation && (
            <span className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => void dictation.start()}
                disabled={busy}
                aria-label={`Dictate (${SPEECH_LANGUAGE_LABEL[voiceLanguage]})`}
                title={`Speak instead of typing · ${SPEECH_LANGUAGE_LABEL[voiceLanguage]}`}
                className="inline-flex h-10 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40"
              >
                <Mic size={19} />
              </button>
              {onCycleLanguage && (
                <button
                  type="button"
                  onClick={onCycleLanguage}
                  aria-label={`Voice input language: ${SPEECH_LANGUAGE_LABEL[voiceLanguage]}. Click to change.`}
                  title="Change voice input language"
                  className="-ml-1 rounded-md px-1 py-0.5 text-[10px] font-semibold text-muted hover:bg-surface-2 hover:text-fg"
                >
                  {SPEECH_LANGUAGE_SHORT[voiceLanguage]}
                </button>
              )}
            </span>
          )}
          <textarea
            ref={ref}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              onDraftChange?.(e.target.value)
            }}
            onKeyDown={(e) => {
              if (isSubmitKey(e)) {
                e.preventDefault()
                submit()
              }
            }}
            onPaste={(e) => {
              if (!onFiles) return
              const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'))
              if (files.length) {
                e.preventDefault()
                onFiles(files)
              }
            }}
            rows={1}
            placeholder={attachmentCount ? 'Ask about the image…' : placeholder}
            aria-label="Message"
            className={cn(
              'max-h-[220px] min-h-[40px] flex-1 resize-none bg-transparent py-2 text-[15px] leading-6 outline-none placeholder:text-muted focus-visible:outline-none',
              !onFiles && 'pl-2',
            )}
          />
          {busy ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              title="Stop generating"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-fg text-bg transition-opacity hover:opacity-80"
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : onVoiceChat && !text.trim() && attachmentCount === 0 ? (
            <button
              type="button"
              onClick={onVoiceChat}
              disabled={disabled}
              aria-label="Start voice chat"
              title={disabled && disabledReason ? disabledReason : 'Voice chat — talk with the AI'}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-fg text-bg transition-opacity hover:opacity-80 disabled:opacity-40"
            >
              <AudioLines size={18} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              aria-label="Send message"
              title={disabled && disabledReason ? disabledReason : 'Send (Enter)'}
              className={cn(
                'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors',
                canSend ? 'bg-accent text-accent-fg hover:opacity-90' : 'bg-surface-2 text-muted',
              )}
            >
              <ArrowUp size={18} strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>
      {dictation?.error && (
        <div role="alert" className="mt-2 flex items-start gap-2 rounded-lg bg-danger/5 px-3 py-1.5 text-xs text-danger">
          <CircleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="flex-1">{dictation.error}</span>
          <button type="button" onClick={dictation.clearError} aria-label="Dismiss" className="opacity-70 hover:opacity-100">
            <X size={13} />
          </button>
        </div>
      )}
      <p className="mt-2 text-center text-[11px] text-muted">
        {disabled && disabledReason
          ? disabledReason
          : 'Runs locally on your machine via Ollama. Enter to send · Shift + Enter for a new line · Drop or paste images.'}
      </p>
    </form>
  )
}
