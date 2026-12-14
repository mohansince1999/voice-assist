import { create } from 'zustand'
import { contextMessages, fitToContext, REPLY_RESERVE, THINKING_RESERVE, toOllamaHistory } from '../lib/chat/history'
import { isNoText, OCR_PROMPT } from '../lib/chat/prompts'
import { cleanTitle, titlePrompt } from '../lib/chat/title'
import type { ChatMessage, Conversation } from '../lib/chat/types'
import { OllamaClient } from '../lib/ollama/client'
import { describeOllamaError, OllamaError } from '../lib/ollama/errors'
import type { ProcessedImage } from '../lib/images/process'
import type { ModelInfo, OllamaMessage } from '../lib/ollama/types'
import { detectLanguage } from '../lib/router/languages'
import { isTranslationModel, type Route } from '../lib/router/modelRouter'
import { buildTranslatePrompt } from '../lib/router/translatePrompt'
import { forgetAllAttachments, forgetAttachments, getAttachmentBase64, saveAttachments, toMeta } from '../lib/storage/attachments'
import * as repo from '../lib/storage/conversations'
import { deriveTitle } from '../lib/utils/format'
import { createId } from '../lib/utils/id'

/** Everything a generation needs from settings/UI. `route` is evaluated per user message. */
export interface GenerationContext {
  baseUrl: string
  thinking: boolean
  keepAlive: string
  autoTitle: boolean
  route: (text: string, opts: { hasImages: boolean; historyHasImages: boolean }) => Route
  /** Context window sent as num_ctx; history is trimmed to fit. */
  numCtx?: number
  /** Extra instruction for normal chat replies (e.g. "keep it short, it will be spoken"). Not stored. */
  system?: string
}

export interface SendOptions {
  /** How the user produced the message; shown on the bubble. */
  via?: 'voice'
}

interface ChatState {
  hydrated: boolean
  storageError: string | null
  /** Conversation metadata, most recently updated first. */
  conversations: Conversation[]
  /** Messages per conversation id, loaded lazily. */
  messages: Record<string, ChatMessage[]>
  activeId: string | null
  /** Conversation currently generating, if any (one generation at a time). */
  busyId: string | null
  /** Model being loaded into memory for the current request (cold start). */
  loadingModel: string | null

  hydrate: () => Promise<void>
  newChat: () => void
  selectChat: (id: string) => Promise<void>
  renameChat: (id: string, title: string) => void
  togglePin: (id: string) => void
  deleteChat: (id: string) => Promise<void>
  clearAll: () => Promise<void>
  send: (text: string, ctx: GenerationContext, images?: ProcessedImage[], opts?: SendOptions) => Promise<void>
  regenerate: (ctx: GenerationContext) => Promise<void>
  editAndResend: (messageId: string, text: string, ctx: GenerationContext) => Promise<void>
  stop: () => void
}

const STREAM_FLUSH_MS = 50

let controller: AbortController | null = null

function sortConversations(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt)
}

export const useChatStore = create<ChatState>((set, get) => {
  /** Run a persistence call; failures are surfaced but never break the chat. */
  const persist = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (err) {
      console.warn('IndexedDB write failed', err)
      set({ storageError: 'Could not save to browser storage. Chats will not survive a reload.' })
    }
  }

  const setMessages = (convId: string, fn: (msgs: ChatMessage[]) => ChatMessage[]) =>
    set((s) => ({ messages: { ...s.messages, [convId]: fn(s.messages[convId] ?? []) } }))

  const patchMessage = (convId: string, id: string, patch: Partial<ChatMessage>) =>
    setMessages(convId, (msgs) => msgs.map((m) => (m.id === id ? { ...m, ...patch } : m)))

  const getMessage = (convId: string, id: string) => get().messages[convId]?.find((m) => m.id === id)

  const touchConversation = (convId: string, patch: Partial<Conversation> = {}) => {
    const conv = get().conversations.find((c) => c.id === convId)
    if (!conv) return
    const next: Conversation = {
      ...conv,
      ...patch,
      updatedAt: patch.updatedAt ?? Date.now(),
      messageCount: get().messages[convId]?.length ?? conv.messageCount,
    }
    set((s) => ({ conversations: sortConversations(s.conversations.map((c) => (c.id === convId ? next : c))) }))
    void persist(() => repo.saveConversation(next))
  }

  const maybeGenerateTitle = async (convId: string, ctx: GenerationContext, model: string) => {
    const conv = get().conversations.find((c) => c.id === convId)
    const msgs = get().messages[convId] ?? []
    if (!ctx.autoTitle || !conv || conv.titleSource !== 'auto' || msgs.length !== 2) return
    const [user, reply] = msgs
    if (reply.status !== 'done' || !reply.content.trim()) return
    try {
      const res = await new OllamaClient(ctx.baseUrl).chat({
        model,
        messages: [{ role: 'user', content: titlePrompt(user.content, reply.content) }],
        keep_alive: ctx.keepAlive,
        options: { num_predict: 24, temperature: 0.3 },
        think: false,
      })
      const title = cleanTitle(res.message.content)
      const current = get().conversations.find((c) => c.id === convId)
      // The user may have renamed it meanwhile.
      if (title && current?.titleSource === 'auto') touchConversation(convId, { title, titleSource: 'ai', updatedAt: current.updatedAt })
    } catch {
      /* titles are best-effort */
    }
  }

  /** Loads base64 images for user messages in `msgs` (vision models only). */
  const loadImages = async (msgs: ChatMessage[]): Promise<Map<string, string[]>> => {
    const map = new Map<string, string[]>()
    for (const m of msgs) {
      if (m.role !== 'user' || !m.attachments?.length) continue
      const imgs = (await Promise.all(m.attachments.map((a) => getAttachmentBase64(a.id)))).filter((x): x is string => !!x)
      if (imgs.length) map.set(m.id, imgs)
    }
    return map
  }

  /**
   * Generates an assistant reply to `user` (which must already be the last
   * message in the conversation), streaming into the store and persisting.
   */
  const generate = async (convId: string, user: ChatMessage, ctx: GenerationContext) => {
    const prior = (get().messages[convId] ?? []).filter((m) => m.id !== user.id)
    const route = ctx.route(user.content, {
      hasImages: !!user.attachments?.length,
      historyHasImages: prior.some((m) => !!m.attachments?.length),
    })
    const now = Date.now()
    const reply: ChatMessage = {
      id: createId(),
      conversationId: convId,
      role: 'assistant',
      content: '',
      createdAt: Math.max(now, user.createdAt + 1),
      status: 'pending',
      model: route.model?.name,
      intent: route.intent,
      routeNote: route.rerouted || route.imageTranslation ? route.reason : undefined,
    }

    if (route.blocked || !route.model) {
      const blocked: ChatMessage = { ...reply, status: 'error', error: { title: 'Not sent', detail: route.blocked ?? route.reason } }
      setMessages(convId, (m) => [...m, blocked])
      touchConversation(convId)
      await persist(() => repo.saveMessage(blocked))
      return
    }

    const model = route.model
    setMessages(convId, (m) => [...m, reply])
    set({ busyId: convId })
    touchConversation(convId, { model: model.name })
    void persist(() => repo.saveMessage(reply))

    controller = new AbortController()
    const signal = controller.signal
    const client = new OllamaClient(ctx.baseUrl)

    // Cold start: tell the user the model is being loaded into memory.
    const announceLoading = (name: string) =>
      void client
        .loadedModels()
        .then((loaded) => {
          if (!loaded.includes(name) && getMessage(convId, reply.id)?.status === 'pending') set({ loadingModel: name })
        })
        .catch(() => {})

    /** Streams one /api/chat call, reporting accumulated text through `onUpdate` (throttled). */
    const streamStep = async (
      m: ModelInfo,
      messages: OllamaMessage[],
      onUpdate: (acc: { content: string; thinking: string; thinkingMs?: number }) => void,
      opts: { think?: boolean } = {},
    ) => {
      announceLoading(m.name)
      let content = ''
      let thinking = ''
      let thinkingStart: number | null = null
      let thinkingMs: number | undefined
      let stats: ChatMessage['stats']
      let timer: ReturnType<typeof setTimeout> | null = null
      const flush = () => {
        timer = null
        onUpdate({ content, thinking, thinkingMs })
      }
      try {
        const stream = client.chatStream(
          {
            model: m.name,
            messages,
            keep_alive: ctx.keepAlive,
            // Only send `think` to models that support it; others reject the field.
            ...(m.capabilities.includes('thinking') ? { think: opts.think ?? ctx.thinking } : {}),
          },
          { signal },
        )
        for await (const chunk of stream) {
          if (get().loadingModel) set({ loadingModel: null })
          const piece = chunk.message
          if (piece?.thinking) {
            thinkingStart ??= Date.now()
            thinking += piece.thinking
          }
          if (piece?.content) {
            if (thinkingStart !== null && thinkingMs === undefined) thinkingMs = Date.now() - thinkingStart
            content += piece.content
          }
          if (chunk.done) {
            const evalSec = (chunk.eval_duration ?? 0) / 1e9
            stats = {
              evalCount: chunk.eval_count,
              tokensPerSecond: chunk.eval_count && evalSec > 0 ? chunk.eval_count / evalSec : undefined,
              totalMs: chunk.total_duration ? chunk.total_duration / 1e6 : undefined,
              loadMs: chunk.load_duration ? chunk.load_duration / 1e6 : undefined,
            }
          }
          if (!timer) timer = setTimeout(flush, STREAM_FLUSH_MS)
        }
      } finally {
        if (timer) clearTimeout(timer)
        if (thinkingStart !== null && thinkingMs === undefined) thinkingMs = Date.now() - thinkingStart
        set({ loadingModel: null })
        onUpdate({ content, thinking, thinkingMs })
      }
      return { content, stats }
    }

    let final: Partial<ChatMessage>
    try {
      if (route.imageTranslation) {
        // Step 1: read the text with a vision model.
        const { extractModel, target } = route.imageTranslation
        patchMessage(convId, reply.id, { phase: `Reading text with ${extractModel.name}…` })
        const imgs = (await loadImages([user])).get(user.id) ?? []
        const step1 = await streamStep(
          extractModel,
          [{ role: 'user', content: OCR_PROMPT, images: imgs }],
          (acc) => patchMessage(convId, reply.id, { extracted: { text: acc.content, model: extractModel.name, done: false } }),
          { think: false },
        )
        const extractedText = step1.content.trim()
        patchMessage(convId, reply.id, { extracted: { text: extractedText, model: extractModel.name, done: true } })
        if (isNoText(extractedText)) {
          patchMessage(convId, reply.id, { extracted: undefined })
          final = { status: 'error', error: { title: 'No text found', detail: `${extractModel.name} could not find readable text in the image.` } }
        } else {
          const source = route.imageTranslation.source ?? detectLanguage(extractedText)
          if (source.code === target.code) {
            final = { status: 'done', content: `The text is already in ${target.name}.` }
          } else {
            // Step 2: translate the extracted text (text-only request).
            patchMessage(convId, reply.id, { phase: `Translating ${source.name} → ${target.name} with ${model.name}…` })
            const prompt = isTranslationModel(model)
              ? buildTranslatePrompt({ text: extractedText, source, target })
              : `Translate the following ${source.name} text into ${target.name}. Reply with only the translation.\n\n${extractedText}`
            const step2 = await streamStep(model, [{ role: 'user', content: prompt }], (acc) =>
              patchMessage(convId, reply.id, { content: acc.content, status: 'streaming' }),
            )
            final = step2.content.trim()
              ? { status: 'done', stats: step2.stats }
              : { status: 'error', error: { title: 'Empty response', detail: `${model.name} returned no text. Try regenerating.` } }
          }
        }
      } else {
        const visionCapable = model.capabilities.includes('vision')
        const context = contextMessages([...prior, user])
        let requestMessages: OllamaMessage[] = route.translation
          ? [{ role: 'user', content: buildTranslatePrompt(route.translation) }]
          : [
              ...(ctx.system ? [{ role: 'system' as const, content: ctx.system }] : []),
              ...toOllamaHistory(context, visionCapable ? await loadImages(context) : undefined),
            ]
        if (ctx.numCtx && !route.translation) {
          const thinks = model.capabilities.includes('thinking') && ctx.thinking
          const fit = fitToContext(requestMessages, ctx.numCtx, thinks ? THINKING_RESERVE : REPLY_RESERVE)
          requestMessages = fit.messages
          if (fit.omitted) patchMessage(convId, reply.id, { omitted: fit.omitted })
        }
        const result = await streamStep(model, requestMessages, (acc) =>
          patchMessage(convId, reply.id, {
            content: acc.content,
            thinking: acc.thinking || undefined,
            thinkingMs: acc.thinkingMs,
            status: acc.content || acc.thinking ? 'streaming' : 'pending',
          }),
        )
        final = result.content.trim()
          ? { status: 'done', stats: result.stats }
          : { status: 'error', error: { title: 'Empty response', detail: `${model.name} returned no text. Try regenerating.` } }
      }
    } catch (err) {
      const aborted = err instanceof OllamaError && err.kind === 'aborted'
      final = aborted ? { status: 'stopped' } : { status: 'error', error: describeOllamaError(err, client.baseUrl) }
    } finally {
      controller = null
    }

    patchMessage(convId, reply.id, { ...final, phase: undefined })
    set({ busyId: null, loadingModel: null })
    touchConversation(convId)
    const saved = getMessage(convId, reply.id)
    if (saved) await persist(() => repo.saveMessage(saved))
    if (final.status === 'done' && !route.translation && !route.imageTranslation) void maybeGenerateTitle(convId, ctx, model.name)
  }

  const api: ChatState = {
    hydrated: false,
    storageError: null,
    conversations: [],
    messages: {},
    activeId: null,
    busyId: null,
    loadingModel: null,

    hydrate: async () => {
      try {
        const conversations = await repo.listConversations()
        set({ conversations: sortConversations(conversations), hydrated: true })
      } catch (err) {
        console.warn('IndexedDB unavailable', err)
        set({ hydrated: true, storageError: 'Browser storage is unavailable (private window?). Chats will not be saved.' })
      }
    },

    // A "new chat" is an empty active slot; the conversation is created on first send.
    newChat: () => set({ activeId: null }),

    selectChat: async (id) => {
      set({ activeId: id })
      if (get().messages[id]) return
      try {
        const msgs = await repo.getMessages(id)
        set((s) => ({ messages: { ...s.messages, [id]: s.messages[id] ?? msgs } }))
      } catch {
        set((s) => ({ messages: { ...s.messages, [id]: s.messages[id] ?? [] }, storageError: 'Could not load this conversation.' }))
      }
    },

    renameChat: (id, title) => {
      const clean = title.replace(/\s+/g, ' ').trim().slice(0, 120)
      const conv = get().conversations.find((c) => c.id === id)
      if (!clean || !conv) return
      touchConversation(id, { title: clean, titleSource: 'user', updatedAt: conv.updatedAt })
    },

    togglePin: (id) => {
      const conv = get().conversations.find((c) => c.id === id)
      if (conv) touchConversation(id, { pinned: !conv.pinned, updatedAt: conv.updatedAt })
    },

    deleteChat: async (id) => {
      if (get().busyId === id) get().stop()
      forgetAttachments((get().messages[id] ?? []).flatMap((m) => m.attachments?.map((a) => a.id) ?? []))
      set((s) => {
        const { [id]: _removed, ...rest } = s.messages
        return { conversations: s.conversations.filter((c) => c.id !== id), messages: rest, activeId: s.activeId === id ? null : s.activeId }
      })
      await persist(() => repo.deleteConversation(id))
    },

    clearAll: async () => {
      get().stop()
      forgetAllAttachments()
      set({ conversations: [], messages: {}, activeId: null })
      await persist(() => repo.clearAllConversations())
    },

    send: async (text, ctx, images = [], opts = {}) => {
      const content = text.trim()
      if ((!content && !images.length) || get().busyId) return
      // Claim the busy flag before any await so a double-click can't send twice.
      set({ busyId: get().activeId ?? 'new' })
      try {
        await sendInner(content, ctx, images, opts)
      } finally {
        set({ busyId: null, loadingModel: null })
      }
    },

    regenerate: async (ctx) => {
      if (get().busyId) return
      set({ busyId: get().activeId })
      try {
        await regenerateInner(ctx)
      } finally {
        set({ busyId: null, loadingModel: null })
      }
    },

    editAndResend: async (messageId, text, ctx) => {
      if (get().busyId) return
      set({ busyId: get().activeId })
      try {
        await editInner(messageId, text, ctx)
      } finally {
        set({ busyId: null, loadingModel: null })
      }
    },

    stop: () => controller?.abort(),
  }
  return api

  async function sendInner(content: string, ctx: GenerationContext, images: ProcessedImage[], opts: SendOptions) {
    const now = Date.now()
    let convId = get().activeId
    if (!convId || !get().conversations.some((c) => c.id === convId)) {
      convId = createId()
      const conv: Conversation = {
        id: convId,
        title: content ? deriveTitle(content) : images.length > 1 ? `${images.length} images` : (images[0]?.name ?? 'Image'),
        titleSource: 'auto',
        createdAt: now,
        updatedAt: now,
        pinned: false,
        messageCount: 0,
      }
      set((s) => ({
        conversations: sortConversations([conv, ...s.conversations]),
        messages: { ...s.messages, [conv.id]: [] },
        activeId: conv.id,
        busyId: conv.id,
      }))
      await persist(() => repo.saveConversation(conv))
    }

    const user: ChatMessage = {
      id: createId(),
      conversationId: convId,
      role: 'user',
      content,
      createdAt: now,
      status: 'done',
      ...(images.length ? { attachments: images.map(toMeta) } : {}),
      ...(opts.via ? { via: opts.via } : {}),
    }
    // Encode now from memory, so sending works even if IndexedDB is unavailable.
    await Promise.all(images.map((img) => getAttachmentBase64(img.id, img.blob)))
    setMessages(convId, (m) => [...m, user])
    await persist(async () => {
      await saveAttachments(convId, user.id, images)
      await repo.saveMessage(user)
    })
    await generate(convId, user, ctx)
  }

  async function regenerateInner(ctx: GenerationContext) {
    const convId = get().activeId
    if (!convId) return
    const msgs = get().messages[convId] ?? []
    const last = msgs.at(-1)
    if (!last || last.role !== 'assistant') return
    const user = [...msgs].reverse().find((m) => m.role === 'user')
    if (!user) return
    setMessages(convId, (m) => m.filter((x) => x.id !== last.id))
    await persist(() => repo.deleteMessages([last.id]))
    await generate(convId, user, ctx)
  }

  async function editInner(messageId: string, text: string, ctx: GenerationContext) {
    const convId = get().activeId
    const content = text.trim()
    if (!convId) return
    const msgs = get().messages[convId] ?? []
    const idx = msgs.findIndex((m) => m.id === messageId && m.role === 'user')
    if (idx < 0 || (!content && !msgs[idx].attachments?.length)) return
    const edited: ChatMessage = { ...msgs[idx], content, editedAt: Date.now() }
    const removedMsgs = msgs.slice(idx + 1)
    const removed = removedMsgs.map((m) => m.id)
    forgetAttachments(removedMsgs.flatMap((m) => m.attachments?.map((a) => a.id) ?? []))
    setMessages(convId, () => [...msgs.slice(0, idx), edited])
    await persist(async () => {
      await repo.deleteMessages(removed)
      await repo.saveMessage(edited)
    })
    await generate(convId, edited, ctx)
  }
})

export function useActiveConversation(): Conversation | null {
  return useChatStore((s) => s.conversations.find((c) => c.id === s.activeId) ?? null)
}

const EMPTY: ChatMessage[] = []
export function useActiveMessages(): ChatMessage[] {
  return useChatStore((s) => (s.activeId ? (s.messages[s.activeId] ?? EMPTY) : EMPTY))
}
