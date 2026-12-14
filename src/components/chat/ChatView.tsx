import { CircleAlert, ImageUp, Languages, Menu, RefreshCw, Route as RouteIcon, ScanText, Sparkles, X } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useGenerationContext } from '../../hooks/useGenerationContext'
import { useDictation } from '../../hooks/useDictation'
import { usePendingImages } from '../../hooks/usePendingImages'
import type { SpeechLanguage } from '../../lib/voice/types'
import { INTENT_LABEL } from '../../lib/router/intents'
import { pickVisionModel, routeRequest } from '../../lib/router/modelRouter'
import { useActiveConversation, useActiveMessages, useChatStore } from '../../store/chatStore'
import { useConversationStore } from '../../store/conversationStore'
import { resolveActiveModel, useOllamaStore } from '../../store/ollamaStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useUiStore } from '../../store/uiStore'
import { LogoMark } from '../brand/Logo'
import { AttachmentTray } from '../composer/AttachmentTray'
import { Composer, type ComposerHandle } from '../composer/Composer'
import { IconButton } from '../ui/IconButton'
import { MessageBubble } from './MessageBubble'

const SUGGESTIONS = [
  'Explain how a hash map works, with a short TypeScript example',
  'Translate to Tamil: Thank you for your help today',
  'Write a polite email asking to reschedule a meeting',
  'Summarise the pros and cons of running AI models locally',
]

const IMAGE_ACTIONS = [
  { label: 'Describe', prompt: 'Describe this image in detail.', Icon: Sparkles },
  { label: 'Extract text', prompt: 'Extract all the text in this image exactly as written.', Icon: ScanText },
  { label: 'Translate to Tamil', prompt: 'Translate the text in this image into Tamil', Icon: Languages },
  { label: 'Translate to English', prompt: 'Translate the text in this image into English', Icon: Languages },
]

/** Distance from the bottom (px) within which we keep auto-scrolling. */
const STICKY_PX = 120

export function ChatView() {
  const conversation = useActiveConversation()
  const messages = useActiveMessages()
  const { busyId, loadingModel, storageError, send, stop, regenerate, editAndResend } = useChatStore()
  const { status, models, error, refresh } = useOllamaStore()
  const settings = useSettingsStore((s) => s.settings)
  const { sidebarOpen, setSidebarOpen } = useUiStore()
  const buildCtx = useGenerationContext()
  const model = resolveActiveModel(models, settings.selectedModel)
  const busy = busyId !== null
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)

  const [draft, setDraft] = useState('')
  const [forceSelected, setForceSelected] = useState(false)
  const pending = usePendingImages()
  const composerRef = useRef<ComposerHandle>(null)
  const dictation = useDictation((text) => composerRef.current?.insert(text))
  const updateSettings = useSettingsStore((s) => s.update)
  const cycleLanguage = () => {
    const order: SpeechLanguage[] = ['en', 'ta', 'tanglish']
    const next = order[(order.indexOf(settings.voice.sttLanguage) + 1) % order.length]
    updateSettings({ voice: { ...settings.voice, sttLanguage: next } })
  }
  const hasImages = pending.images.length > 0
  const historyHasImages = messages.some((m) => !!m.attachments?.length)
  const visionModel = pickVisionModel(models, model)
  const [dragDepth, setDragDepth] = useState(0)
  const deferredDraft = useDeferredValue(draft)
  const preview = useMemo(
    () =>
      deferredDraft.trim() || hasImages
        ? routeRequest({
            text: deferredDraft,
            hasImages,
            historyHasImages,
            models,
            selectedModel: settings.selectedModel,
            mode: settings.routingMode,
            forceSelected,
          })
        : null,
    [deferredDraft, hasImages, historyHasImages, models, settings.selectedModel, settings.routingMode, forceSelected],
  )

  // Stable callbacks so memoised message bubbles don't re-render on every streamed update.
  const ctxRef = useRef(buildCtx)
  useEffect(() => {
    ctxRef.current = buildCtx
  }, [buildCtx])
  const onRegenerate = useCallback(() => {
    stickRef.current = true
    void regenerate(ctxRef.current())
  }, [regenerate])
  const onEdit = useCallback(
    (id: string, text: string) => {
      stickRef.current = true
      void editAndResend(id, text, ctxRef.current())
    },
    [editAndResend],
  )

  const last = messages.at(-1)
  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id

  // Keep the view pinned to the bottom while streaming, unless the user scrolled up.
  useEffect(() => {
    const el = scrollRef.current
    if (el && stickRef.current) el.scrollTop = el.scrollHeight
  }, [messages.length, last?.content.length, last?.thinking?.length, last?.status])

  useEffect(() => {
    stickRef.current = true
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [conversation?.id])

  const disabledReason =
    status === 'offline'
      ? 'Ollama is not reachable — check Settings.'
      : status === 'online' && !model
        ? 'No chat model installed in Ollama.'
        : undefined

  const handleSend = (text: string) => {
    if (!model || busy) return
    stickRef.current = true
    const ctx = buildCtx({ forceSelected })
    setForceSelected(false)
    setDraft('')
    void send(text, ctx, pending.take())
  }

  const isFileDrag = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files')

  const routeBanner =
    preview && (preview.rerouted || preview.blocked || forceSelected) ? (
      <div className="mb-2 flex items-center gap-2 rounded-2xl border border-border bg-surface px-3 py-2 text-xs" role="status">
        <RouteIcon size={14} className={preview.blocked ? 'text-danger' : 'text-accent'} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{INTENT_LABEL[preview.intent]}</span>
          <span className="text-muted"> · {preview.blocked ?? preview.reason}</span>
        </span>
        {preview.rerouted && !forceSelected && model && (
          <button type="button" onClick={() => setForceSelected(true)} className="shrink-0 rounded-md px-2 py-0.5 text-muted hover:bg-surface-2 hover:text-fg">
            Use {model.name} instead
          </button>
        )}
        {forceSelected && (
          <button type="button" onClick={() => setForceSelected(false)} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-muted hover:bg-surface-2 hover:text-fg">
            <X size={12} aria-hidden="true" /> Undo
          </button>
        )}
      </div>
    ) : null

  return (
    <main
      className="relative flex h-full min-w-0 flex-1 flex-col bg-bg"
      onDragEnter={(e) => {
        if (!isFileDrag(e)) return
        e.preventDefault()
        setDragDepth((d) => d + 1)
      }}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(e) => {
        if (!isFileDrag(e)) return
        setDragDepth((d) => Math.max(0, d - 1))
      }}
      onDrop={(e) => {
        if (!isFileDrag(e)) return
        e.preventDefault()
        setDragDepth(0)
        void pending.add(Array.from(e.dataTransfer.files))
      }}
    >
      {dragDepth > 0 && (
        <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-accent bg-bg/85 text-center backdrop-blur-sm">
          <ImageUp size={36} className="text-accent" aria-hidden="true" />
          <p className="text-lg font-medium">Drop images to attach</p>
          <p className="text-sm text-muted">JPG, PNG or WEBP · up to 4 images · 20 MB each</p>
        </div>
      )}
      <header className="flex h-14 shrink-0 items-center gap-2 px-3">
        {!sidebarOpen && (
          <IconButton label="Open sidebar" onClick={() => setSidebarOpen(true)}>
            <Menu size={18} />
          </IconButton>
        )}
        <h1 className="min-w-0 truncate text-sm font-medium">{conversation?.title ?? 'New chat'}</h1>
        {model && (
          <span className="ml-auto hidden truncate rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted sm:inline">
            {model.name}
            {settings.routingMode === 'auto' && ' · auto-routing'}
          </span>
        )}
      </header>

      {(status === 'offline' && error) || storageError ? (
        <div role="alert" className="mx-auto mb-2 flex w-full max-w-3xl gap-3 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm">
          <CircleAlert size={18} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{status === 'offline' && error ? error.title : 'Storage problem'}</p>
            <p className="break-words text-muted">{status === 'offline' && error ? error.detail : storageError}</p>
          </div>
          {status === 'offline' && (
            <button
              type="button"
              onClick={() => void refresh(settings.ollamaUrl)}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border px-2 text-xs hover:bg-surface-2"
            >
              <RefreshCw size={12} aria-hidden="true" /> Retry
            </button>
          )}
        </div>
      ) : null}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_PX
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-4 text-center">
            <LogoMark size={48} />
            <h2 className="mt-4 text-2xl font-semibold tracking-tight">How can I help today?</h2>
            <p className="mt-1 text-sm text-muted">Private, on-device AI. Nothing leaves this computer.</p>
            <div className="mt-8 grid w-full gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={!model || busy || status !== 'online'}
                  onClick={() => handleSend(s)}
                  className="rounded-2xl border border-border bg-surface px-4 py-3 text-left text-sm transition-colors hover:bg-surface-2 disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
            {messages.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                busy={busy}
                loadingModel={loadingModel}
                isLastAssistant={m.id === lastAssistantId && m.id === last?.id}
                onRegenerate={onRegenerate}
                onEdit={onEdit}
              />
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pt-2 pb-3">
        {hasImages && !draft.trim() && !busy && (
          <div className="mx-auto mb-2 flex w-full max-w-3xl flex-wrap gap-2" aria-label="Image quick actions">
            {IMAGE_ACTIONS.map(({ label, prompt, Icon }) => (
              <button
                key={label}
                type="button"
                disabled={!visionModel || status !== 'online'}
                onClick={() => handleSend(prompt)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs transition-colors hover:bg-surface-2 disabled:opacity-50"
              >
                <Icon size={13} className="text-accent" aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
        )}
        <Composer
          onSend={handleSend}
          onStop={stop}
          busy={busy}
          disabled={!model || status === 'offline' || pending.processing > 0}
          disabledReason={pending.processing > 0 ? 'Preparing images…' : disabledReason}
          onDraftChange={setDraft}
          banner={routeBanner}
          attachmentCount={pending.images.length}
          onFiles={(files) => void pending.add(files)}
          handleRef={composerRef}
          dictation={dictation}
          voiceLanguage={settings.voice.sttLanguage}
          onCycleLanguage={cycleLanguage}
          onVoiceChat={() => {
            dictation.cancel()
            stickRef.current = true
            useConversationStore.getState().start()
          }}
          attachments={
            <AttachmentTray
              images={pending.images}
              processing={pending.processing}
              errors={pending.errors}
              warning={!visionModel ? 'None of your installed models can read images — this message cannot be sent.' : undefined}
              onRemove={pending.remove}
              onDismissErrors={pending.dismissErrors}
            />
          }
        />
      </div>
    </main>
  )
}
