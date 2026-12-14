import { create } from 'zustand'
import type { SpokenLanguage } from '../lib/voice/tts/text'
import { SpeechPlayer, type PlayerState, type PlayerVoice } from '../lib/voice/tts/player'
import { getPiperEngine, shouldUsePiper, type PiperStatus } from '../lib/voice/tts/piper/engine'
import { loadVoices, pickVoice, speechSynthesisSupported, toVoiceInfo, type VoiceInfo } from '../lib/voice/tts/voices'
import type { VoiceSettings } from '../lib/voice/types'

export interface SpeechStream {
  append: (text: string) => void
  end: (text?: string) => void
}

interface VoiceState {
  supported: boolean
  voicesLoaded: boolean
  voices: VoiceInfo[]
  /** Offline Piper Tamil voice: installed, loading, ready…  */
  piperStatus: PiperStatus
  piperError: string | null
  /** Loads the Piper model now (e.g. from Settings → Test). */
  preloadPiper: () => Promise<void>
  /** Assistant message currently being read aloud. */
  speakingId: string | null
  playerState: PlayerState
  /** Last problem while speaking, e.g. no Tamil voice. */
  notice: string | null
  /** Message the notice belongs to. */
  noticeId: string | null
  loadVoices: () => Promise<void>
  speak: (id: string, text: string, voice: VoiceSettings, onEnd?: () => void) => Promise<void>
  /**
   * Speaks a reply while it streams. `onEnd` fires when everything has been
   * spoken (not when stopped). Returns null if the browser cannot speak.
   */
  speakStream: (id: string, voice: VoiceSettings, onEnd?: () => void) => Promise<SpeechStream | null>
  pause: () => void
  resume: () => void
  stop: () => void
  clearNotice: () => void
}

let player: SpeechPlayer | null = null
const getPlayer = () => (player ??= new SpeechPlayer())

const LANG_NAME: Record<SpokenLanguage, string> = { en: 'English', ta: 'Tamil' }
const PIPER_LOADING = 'Loading the offline Tamil voice — the first sentence takes a few seconds…'

export const useVoiceStore = create<VoiceState>((set, get) => {
  const piper = getPiperEngine()
  piper.subscribe(() => {
    set({ piperStatus: piper.status, piperError: piper.error })
    if (piper.status !== 'loading' && get().notice === PIPER_LOADING) set({ notice: null, noticeId: null })
  })
  return {
  supported: speechSynthesisSupported(),
  piperStatus: piper.status,
  piperError: null,
  preloadPiper: () => piper.preload(),
  voicesLoaded: false,
  voices: [],
  speakingId: null,
  playerState: 'idle',
  notice: null,
  noticeId: null,

  loadVoices: async () => {
    void piper.detect()
    if (!get().supported) return set({ voicesLoaded: true })
    const voices = (await loadVoices()).map(toVoiceInfo)
    set({ voices, voicesLoaded: true })
    // Chrome may add voices later (e.g. after speech-dispatcher starts).
    speechSynthesis.onvoiceschanged = () => set({ voices: speechSynthesis.getVoices().map(toVoiceInfo) })
  },

  speak: async (id, text, voice, onEnd) => {
    const stream = await get().speakStream(id, voice, onEnd)
    stream?.end(text)
  },

  speakStream: async (id, voice, onEnd) => {
    await piper.detect()
    if (!get().supported && piper.status === 'missing') {
      set({ notice: 'This browser cannot speak text.', noticeId: id })
      onEnd?.()
      return null
    }
    if (!get().voicesLoaded) await get().loadVoices()
    const p = getPlayer()
    const raw = get().supported ? speechSynthesis.getVoices() : []
    const missing = new Set<SpokenLanguage>()
    const piperVoice = piper.voiceFor(voice.piperSpeaker)
    const resolve = (lang: SpokenLanguage): PlayerVoice | null => {
      if (shouldUsePiper(lang, voice.ttsVoiceTa, piper.status)) {
        if (piper.status !== 'ready' && !get().notice) set({ noticeId: id, notice: PIPER_LOADING })
        return piperVoice
      }
      const preferred = lang === 'ta' ? (voice.ttsVoiceTa === 'piper' ? null : voice.ttsVoiceTa) : voice.ttsVoiceEn
      const info = pickVoice(lang, get().voices, { preferred, allowOnline: voice.ttsAllowOnline })
      return info ? (raw.find((v) => v.voiceURI === info.uri) ?? null) : null
    }
    set({ speakingId: id, notice: null, noticeId: null })
    let finished = false
    const unsub = p.subscribe((s) => {
      set({ playerState: s })
      if (s === 'idle') {
        unsub()
        if (get().speakingId === id) set({ speakingId: null })
      }
    })
    p.begin({
      rate: voice.ttsRate,
      voiceFor: resolve,
      onMissingVoice: (lang) => {
        if (missing.has(lang)) return
        missing.add(lang)
        set({
          noticeId: id,
          notice: `No ${voice.ttsAllowOnline ? '' : 'offline '}${LANG_NAME[lang]} voice is available in this browser, so ${LANG_NAME[lang]} sentences were skipped. See Settings → Voice.`,
        })
      },
      onVoiceError: (err) =>
        set({ noticeId: id, notice: `The offline Tamil voice failed: ${err instanceof Error ? err.message : String(err)}` }),
      onEnd: () => {
        finished = true
        if (get().speakingId === id) set({ speakingId: null, playerState: 'idle' })
        onEnd?.()
      },
    })
    return {
      append: (text: string) => p.append(text),
      end: (text?: string) => {
        p.end(text)
        if (p.state === 'idle' && !finished) unsub()
      },
    }
  },

  pause: () => player?.pause(),
  resume: () => player?.resume(),
  stop: () => {
    player?.stop()
    set({ speakingId: null, playerState: 'idle' })
  },
  clearNotice: () => set({ notice: null, noticeId: null }),
  }
})
