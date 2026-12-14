import { create } from 'zustand'
import { buildGenerationContext } from '../hooks/useGenerationContext'
import type { ChatMessage } from '../lib/chat/types'
import { VoiceError, watchForSpeech } from '../lib/voice/audio/recorder'
import { createSttEngine } from '../lib/voice/stt'
import type { SttSession } from '../lib/voice/stt/types'
import { shouldUsePiper } from '../lib/voice/tts/piper/engine'
import { pickVoice } from '../lib/voice/tts/voices'
import type { ConversationMode, Privacy, SpeechLanguage, VoiceSettings } from '../lib/voice/types'
import { useChatStore } from './chatStore'
import { useOllamaStore } from './ollamaStore'
import { useSettingsStore } from './settingsStore'
import { useVoiceStore, type SpeechStream } from './voiceStore'

/**
 * off          – voice screen closed
 * idle         – waiting for the user (tap / hold to talk)
 * starting     – opening the microphone / speech engine
 * listening    – recording the user's turn
 * transcribing – turning the recording into text
 * thinking     – waiting for the first words of the reply
 * responding   – reply streaming, shown as text (not spoken)
 * speaking     – reply being read aloud
 */
export type ConversationPhase = 'off' | 'idle' | 'starting' | 'listening' | 'transcribing' | 'thinking' | 'responding' | 'speaking'

/** Instruction added to voice turns so replies sound natural when spoken. */
export function voiceSystemPrompt(language: SpeechLanguage): string {
  const lang =
    language === 'ta'
      ? 'Reply in Tamil, in Tamil script.'
      : language === 'tanglish'
        ? 'Reply in Tanglish: Tamil and English mixed, written in Latin letters.'
        : 'Reply in the language the user speaks.'
  return (
    'You are in a spoken conversation: the user is talking to you and your reply will be read aloud. ' +
    'Answer in short, natural spoken sentences — usually one to three. Do not use markdown, headings, lists, tables, code blocks or emoji ' +
    `unless the user explicitly asks. ${lang} If the transcript looks garbled, ask the user to repeat.`
  )
}

/** Empty turns in a row before hands-free listening pauses. */
const MAX_EMPTY_TURNS = 2
/** Hands-free: stop waiting if nobody speaks for this long. */
const NO_SPEECH_MS = 8000

interface ConversationState {
  open: boolean
  phase: ConversationPhase
  level: number
  /** Live transcript from streaming engines. */
  interim: string
  /** Speech detected in the current turn. */
  heard: boolean
  /** Assistant message of the current (or last) turn. */
  replyId: string | null
  /** Where the current turn's audio is processed. */
  privacy: Privacy | null
  error: string | null
  notice: string | null
  /** Replies are shown as text because no voice can speak them. */
  speechUnavailable: string | null

  start: () => void
  end: () => void
  listen: () => Promise<void>
  /** Stops recording and sends the turn. `auto` = ended by silence or time limit. */
  finishTurn: (reason?: 'auto' | 'manual') => Promise<void>
  /** Stops the reply (speech and generation). Then listens again if `listenAfter`. */
  interrupt: (listenAfter?: boolean) => void
  /** Main button tap. */
  toggle: () => void
  /** Push-to-talk. */
  pressTalk: () => void
  releaseTalk: () => void
  setMode: (mode: ConversationMode) => void
  setLanguage: (language: SpeechLanguage) => void
  setAutoSpeak: (on: boolean) => void
  dismiss: () => void
}

// Async work checks `turn` so anything superseded (interrupted, ended) is ignored.
let turn = 0
let session: SttSession | null = null
/** Push-to-talk released while the microphone was still opening. */
let finishWhenReady = false
let emptyTurns = 0
let unsubChat: (() => void) | null = null
let stopWatch: (() => void) | null = null
/** Resolves the wait for the current reply to finish being spoken. */
let releaseSpeech: (() => void) | null = null

const voice = (): VoiceSettings => useSettingsStore.getState().settings.voice
const updateVoice = (patch: Partial<VoiceSettings>) => useSettingsStore.getState().update({ voice: { ...voice(), ...patch } })
const handsFree = () => voice().conversationMode === 'handsfree'
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

function stopReplySide() {
  unsubChat?.()
  unsubChat = null
  stopWatch?.()
  stopWatch = null
  if (useVoiceStore.getState().speakingId) useVoiceStore.getState().stop()
  releaseSpeech?.()
  releaseSpeech = null
}

/** Resolves once no reply is generating (e.g. after an interrupted one has wound down). */
function chatIdle(timeoutMs = 5000): Promise<void> {
  if (!useChatStore.getState().busyId) return Promise.resolve()
  return new Promise((resolve) => {
    const t = setTimeout(done, timeoutMs)
    const unsub = useChatStore.subscribe((s) => !s.busyId && done())
    function done() {
      clearTimeout(t)
      unsub()
      resolve()
    }
  })
}

/** Why replies cannot be spoken, or null if they can. */
function speechProblem(v: VoiceSettings): string | null {
  const vs = useVoiceStore.getState()
  // The bundled Piper voice speaks Tamil without any browser voice.
  if (shouldUsePiper('ta', v.ttsVoiceTa, vs.piperStatus)) return null
  if (!vs.supported) return 'This browser cannot speak, so replies are shown as text.'
  if (!vs.voicesLoaded) return null
  const en = pickVoice('en', vs.voices, { preferred: v.ttsVoiceEn, allowOnline: v.ttsAllowOnline })
  const ta = pickVoice('ta', vs.voices, { preferred: v.ttsVoiceTa === 'piper' ? null : v.ttsVoiceTa, allowOnline: v.ttsAllowOnline })
  if (en || ta) return null
  return v.ttsAllowOnline
    ? 'This browser has no voices, so replies are shown as text.'
    : 'No offline voice is available in this browser, so replies are shown as text. You can allow online voices in Settings → Voice.'
}

export const useConversationStore = create<ConversationState>((set, get) => {
  const reset = { level: 0, interim: '', heard: false, error: null, notice: null }

  /** Sends the transcript and follows the reply until it has been shown and spoken. */
  const respond = async (text: string, my: number) => {
    set({ phase: 'thinking', interim: '', notice: null, error: null, replyId: null })
    await chatIdle()
    if (my !== turn) return

    const settings = useSettingsStore.getState().settings
    const v = settings.voice
    const ctx = buildGenerationContext(settings, useOllamaStore.getState().models, { thinking: false, system: voiceSystemPrompt(v.sttLanguage) })
    const chat = useChatStore.getState()
    const before = new Set((chat.messages[chat.activeId ?? ''] ?? []).map((m) => m.id))
    const problem = v.autoSpeak ? speechProblem(v) : null
    set({ speechUnavailable: problem })
    const speak = v.autoSpeak && !problem

    let reply: ChatMessage | null = null
    const speech: { stream: Promise<SpeechStream | null> | null; spoken: Promise<void> } = { stream: null, spoken: Promise.resolve() }
    const findReply = (): ChatMessage | null => {
      const s = useChatStore.getState()
      const last = (s.messages[s.activeId ?? ''] ?? []).at(-1)
      return last && last.role === 'assistant' && !before.has(last.id) ? last : null
    }
    const onChat = () => {
      if (my !== turn) return
      const r = findReply()
      if (!r) return
      if (!reply) set({ replyId: r.id })
      reply = r
      if (!r.content) return
      if (speak && !speech.stream) {
        speech.spoken = new Promise<void>((resolve) => {
          releaseSpeech = resolve
          speech.stream = useVoiceStore.getState().speakStream(r.id, v, resolve)
        })
        set({ phase: 'speaking' })
        if (v.bargeIn && handsFree()) {
          void watchForSpeech(() => my === turn && get().interrupt(true))
            .then((stop) => (my === turn ? (stopWatch = stop) : stop()))
            .catch(() => {})
        }
      } else if (!speak && get().phase === 'thinking') set({ phase: 'responding' })
      if (r.status === 'streaming') void speech.stream?.then((s) => s?.append(r.content))
    }
    unsubChat = useChatStore.subscribe(onChat)

    await useChatStore.getState().send(text, ctx, [], { via: 'voice' })
    if (my !== turn) return
    onChat()
    unsubChat?.()
    unsubChat = null

    const final = findReply()
    if (!final || final.status === 'error') {
      stopReplySide()
      set({ phase: 'idle', error: final?.error ? `${final.error.title}: ${final.error.detail}` : 'No reply was received.' })
      return
    }
    if (speech.stream) {
      const sv = await speech.stream
      sv?.end(final.content)
      if (sv) await speech.spoken
    }
    if (my !== turn) return
    stopReplySide()
    const missing = useVoiceStore.getState().noticeId === final.id ? useVoiceStore.getState().notice : null
    if (missing) set({ notice: missing })
    if (handsFree()) void get().listen()
    else set({ phase: 'idle' })
  }

  return {
    open: false,
    phase: 'off',
    replyId: null,
    privacy: null,
    speechUnavailable: null,
    ...reset,

    start: () => {
      if (get().open) return
      turn++
      emptyTurns = 0
      set({ open: true, phase: 'idle', replyId: null, speechUnavailable: null, ...reset })
      void useVoiceStore
        .getState()
        .loadVoices()
        .then(() => get().open && voice().autoSpeak && set({ speechUnavailable: speechProblem(voice()) }))
      if (handsFree()) void get().listen()
    },

    end: () => {
      turn++
      session?.cancel()
      session = null
      finishWhenReady = false
      stopReplySide()
      set({ open: false, phase: 'off', replyId: null, ...reset })
    },

    listen: async () => {
      const my = ++turn
      session?.cancel()
      session = null
      finishWhenReady = false
      stopReplySide()
      set({ phase: 'starting', ...reset, notice: get().notice })
      const settings = useSettingsStore.getState().settings
      const v = settings.voice
      try {
        const engine = await createSttEngine(v, v.sttLanguage, {
          baseUrl: settings.ollamaUrl,
          keepAlive: settings.keepAlive,
          models: useOllamaStore.getState().models,
        })
        if (my !== turn) return
        set({ privacy: engine.privacy })
        const s = await engine.start(v.sttLanguage, {
          onLevel: (level) => my === turn && set({ level }),
          onInterim: (interim) => my === turn && set({ interim, heard: get().heard || !!interim }),
          onSpeechStart: () => my === turn && set({ heard: true, notice: null }),
          onAutoStop: () => my === turn && void get().finishTurn('auto'),
          endpointing: v.conversationMode === 'handsfree' ? { silenceMs: v.endSilenceMs, noSpeechMs: NO_SPEECH_MS } : undefined,
        })
        if (my !== turn) return s.cancel()
        session = s
        set({ phase: 'listening' })
        if (finishWhenReady) void get().finishTurn('manual')
      } catch (err) {
        if (my === turn) set({ phase: 'idle', error: message(err) })
      }
    },

    finishTurn: async (reason = 'manual') => {
      const s = session
      if (!s) {
        if (get().phase === 'starting') finishWhenReady = true
        return
      }
      session = null
      finishWhenReady = false
      const my = turn
      let text = ''
      // Hands-free turn that ended without any speech: don't send noise to the model.
      if (reason === 'auto' && handsFree() && !get().heard) s.cancel()
      else {
        set({ phase: 'transcribing', level: 0 })
        try {
          text = await s.stop()
        } catch (err) {
          if (my !== turn || (err instanceof VoiceError && err.code === 'aborted')) return
          set({ phase: 'idle', error: message(err) })
          return
        }
      }
      if (my !== turn) return
      if (!text) {
        emptyTurns++
        if (handsFree() && emptyTurns < MAX_EMPTY_TURNS) {
          set({ notice: 'I didn’t catch that — still listening.' })
          void get().listen()
        } else {
          emptyTurns = 0
          set({ phase: 'idle', level: 0, notice: handsFree() ? 'Paused — tap the microphone when you want to talk.' : 'No speech was detected.' })
        }
        return
      }
      emptyTurns = 0
      await respond(text, my)
    },

    interrupt: (listenAfter = handsFree()) => {
      turn++
      stopReplySide()
      const chat = useChatStore.getState()
      if (chat.busyId) chat.stop()
      emptyTurns = 0
      if (listenAfter) void get().listen()
      else set({ phase: 'idle', level: 0 })
    },

    toggle: () => {
      const { phase } = get()
      if (phase === 'idle') void get().listen()
      else if (phase === 'starting' || phase === 'listening') void get().finishTurn('manual')
      else if (phase === 'thinking' || phase === 'responding' || phase === 'speaking') get().interrupt(true)
    },

    pressTalk: () => {
      const { phase } = get()
      if (phase === 'thinking' || phase === 'responding' || phase === 'speaking') get().interrupt(true)
      else if (phase === 'idle') void get().listen()
    },

    releaseTalk: () => {
      const { phase } = get()
      if (phase === 'starting' || phase === 'listening') void get().finishTurn('manual')
    },

    setMode: (mode) => {
      if (voice().conversationMode === mode) return
      updateVoice({ conversationMode: mode })
      const { phase, open } = get()
      if (!open) return
      if (mode === 'ptt' && (phase === 'starting' || phase === 'listening')) {
        turn++
        session?.cancel()
        session = null
        set({ phase: 'idle', ...reset })
      } else if (mode === 'handsfree' && phase === 'idle') void get().listen()
    },

    setLanguage: (language) => {
      updateVoice({ sttLanguage: language })
      const { phase } = get()
      // Restart an open turn so the new language takes effect.
      if (phase === 'listening' || phase === 'starting') void get().listen()
    },

    setAutoSpeak: (on) => {
      updateVoice({ autoSpeak: on })
      if (!on && get().phase === 'speaking') {
        // Stop talking but keep the conversation going; the reply stays on screen.
        if (useVoiceStore.getState().speakingId) useVoiceStore.getState().stop()
        releaseSpeech?.()
        releaseSpeech = null
        set({ phase: 'responding' })
      }
      set({ speechUnavailable: on ? speechProblem(voice()) : null })
    },

    dismiss: () => set({ error: null, notice: null }),
  }
})
