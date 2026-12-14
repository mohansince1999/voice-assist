import type { SpokenLanguage } from './text'

export interface VoiceInfo {
  uri: string
  name: string
  lang: string
  /** true = synthesised on this device; false = sent to a server (e.g. Chrome's "Google …" voices). */
  local: boolean
  isDefault: boolean
}

export function speechSynthesisSupported(): boolean {
  return typeof globalThis.speechSynthesis !== 'undefined' && typeof globalThis.SpeechSynthesisUtterance !== 'undefined'
}

/** Voices load asynchronously in Chrome; wait for `voiceschanged` (bounded). */
export async function loadVoices(timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  if (!speechSynthesisSupported()) return []
  const now = speechSynthesis.getVoices()
  if (now.length) return now
  return new Promise((resolve) => {
    const done = () => {
      speechSynthesis.removeEventListener('voiceschanged', done)
      clearTimeout(t)
      resolve(speechSynthesis.getVoices())
    }
    const t = setTimeout(done, timeoutMs)
    speechSynthesis.addEventListener('voiceschanged', done)
  })
}

export function toVoiceInfo(v: SpeechSynthesisVoice): VoiceInfo {
  return { uri: v.voiceURI, name: v.name, lang: v.lang, local: v.localService, isDefault: v.default }
}

export function voicesFor(lang: SpokenLanguage, voices: VoiceInfo[]): VoiceInfo[] {
  const prefix = lang === 'ta' ? 'ta' : 'en'
  return voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(prefix) || (lang === 'ta' && /tamil/i.test(v.name)))
}

/**
 * Picks the voice for a language: the user's choice if still present and
 * permitted, else the best local voice (en-IN/ta-IN first), else an online
 * voice only when allowed. Returns null when nothing suitable exists — the
 * caller must tell the user rather than read Tamil with an English voice.
 */
export function pickVoice(lang: SpokenLanguage, voices: VoiceInfo[], opts: { preferred: string | null; allowOnline: boolean }): VoiceInfo | null {
  const candidates = voicesFor(lang, voices).filter((v) => v.local || opts.allowOnline)
  if (opts.preferred) {
    const chosen = candidates.find((v) => v.uri === opts.preferred)
    if (chosen) return chosen
  }
  const score = (v: VoiceInfo) => (v.local ? 4 : 0) + (/-IN$/i.test(v.lang) ? 2 : 0) + (v.isDefault ? 1 : 0)
  return [...candidates].sort((a, b) => score(b) - score(a))[0] ?? null
}
