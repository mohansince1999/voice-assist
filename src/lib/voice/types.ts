export type SpeechLanguage = 'en' | 'ta' | 'tanglish'

export const SPEECH_LANGUAGE_LABEL: Record<SpeechLanguage, string> = { en: 'English', ta: 'தமிழ்', tanglish: 'Tanglish' }
export const SPEECH_LANGUAGE_SHORT: Record<SpeechLanguage, string> = { en: 'EN', ta: 'TA', tanglish: 'TAN' }

/** Where the audio is processed — always shown to the user. */
export type Privacy = 'local' | 'on-device' | 'cloud'

export type SttEngineId = 'ollama' | 'webspeech'

export interface VoiceSettings {
  sttEngine: SttEngineId
  sttLanguage: SpeechLanguage
  /** Ollama model with the `audio` capability; null = first available. */
  sttModel: string | null
  /** Explicit consent: browser speech recognition may send audio to the browser vendor's servers. */
  webSpeechAllowed: boolean
  /** Ask the browser to recognise on-device (only if it reports a language pack available). */
  webSpeechOnDevice: boolean
  /** Speaker of the offline Piper Tamil voice (it has 40). */
  piperSpeaker: number
  /** voiceURI per language; null = automatic; ttsVoiceTa 'piper' = the offline Piper voice. */
  ttsVoiceEn: string | null
  ttsVoiceTa: string | null
  ttsRate: number
  /** Allow voices that synthesise on a remote server (e.g. "Google …" voices in Chrome). */
  ttsAllowOnline: boolean
  /** Speak replies aloud in voice conversations. */
  autoSpeak: boolean
  /** Hands-free ends a turn when you pause; push-to-talk records while held. */
  conversationMode: ConversationMode
  /** Interrupt a spoken reply by starting to talk (needs headphones: speaker output is not echo-cancelled). */
  bargeIn: boolean
  /** Pause that ends a hands-free turn, in ms. */
  endSilenceMs: number
}

export type ConversationMode = 'handsfree' | 'ptt'
export const END_SILENCE_OPTIONS = [800, 1200, 2000] as const

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  sttEngine: 'ollama',
  sttLanguage: 'en',
  sttModel: null,
  webSpeechAllowed: false,
  webSpeechOnDevice: true,
  ttsVoiceEn: null,
  ttsVoiceTa: null,
  piperSpeaker: 0,
  ttsRate: 1,
  ttsAllowOnline: false,
  autoSpeak: true,
  conversationMode: 'handsfree',
  bargeIn: false,
  endSilenceMs: 1200,
}

export function sanitizeVoiceSettings(raw: unknown): VoiceSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_VOICE_SETTINGS
  const bool = (k: keyof VoiceSettings) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (d[k] as boolean))
  const strOrNull = (k: keyof VoiceSettings) => (typeof r[k] === 'string' && r[k] ? (r[k] as string) : null)
  const rate = typeof r.ttsRate === 'number' && Number.isFinite(r.ttsRate) ? Math.min(2, Math.max(0.5, r.ttsRate)) : d.ttsRate
  return {
    sttEngine: r.sttEngine === 'webspeech' ? 'webspeech' : 'ollama',
    sttLanguage: r.sttLanguage === 'ta' || r.sttLanguage === 'tanglish' ? r.sttLanguage : 'en',
    sttModel: strOrNull('sttModel'),
    webSpeechAllowed: bool('webSpeechAllowed'),
    webSpeechOnDevice: bool('webSpeechOnDevice'),
    ttsVoiceEn: strOrNull('ttsVoiceEn'),
    ttsVoiceTa: strOrNull('ttsVoiceTa'),
    piperSpeaker: Number.isInteger(r.piperSpeaker) && (r.piperSpeaker as number) >= 0 && (r.piperSpeaker as number) < 64 ? (r.piperSpeaker as number) : 0,
    ttsRate: rate,
    ttsAllowOnline: bool('ttsAllowOnline'),
    autoSpeak: bool('autoSpeak'),
    conversationMode: r.conversationMode === 'ptt' ? 'ptt' : 'handsfree',
    bargeIn: bool('bargeIn'),
    endSilenceMs: (END_SILENCE_OPTIONS as readonly number[]).includes(r.endSilenceMs as number) ? (r.endSilenceMs as number) : d.endSilenceMs,
  }
}
