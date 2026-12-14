import { VoiceError } from '../audio/recorder'
import type { Privacy, SpeechLanguage } from '../types'
import type { SttEngine } from './types'

/** Minimal typing of the Web Speech recognition API (vendor-prefixed in some browsers). */
interface RecognitionResult {
  isFinal: boolean
  0: { transcript: string }
}
interface RecognitionEvent {
  resultIndex: number
  results: ArrayLike<RecognitionResult>
}
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally?: boolean
  onresult: ((e: RecognitionEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
export type OnDeviceAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unknown'
interface RecognitionCtor {
  new (): Recognition
  available?: (opts: { langs: string[]; processLocally: boolean }) => Promise<OnDeviceAvailability>
  install?: (opts: { langs: string[]; processLocally: boolean }) => Promise<boolean>
}

export function getRecognitionCtor(): RecognitionCtor | null {
  const w = globalThis as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** BCP-47 tags. Tanglish is recognised as Indian English, which keeps Latin script. */
export const RECOGNITION_LANG: Record<SpeechLanguage, string> = { en: 'en-IN', ta: 'ta-IN', tanglish: 'en-IN' }

export async function onDeviceAvailability(language: SpeechLanguage): Promise<OnDeviceAvailability> {
  const SR = getRecognitionCtor()
  if (!SR?.available) return 'unknown'
  try {
    return await SR.available({ langs: [RECOGNITION_LANG[language]], processLocally: true })
  } catch {
    return 'unknown'
  }
}

/** Asks the browser to download its on-device language pack. Only call from an explicit user action. */
export async function installOnDevice(language: SpeechLanguage): Promise<boolean> {
  const SR = getRecognitionCtor()
  if (!SR?.install) return false
  return SR.install({ langs: [RECOGNITION_LANG[language]], processLocally: true })
}

const ERRORS: Record<string, [VoiceError['code'], string]> = {
  'not-allowed': ['permission', 'Microphone access was blocked. Allow it from the address bar and try again.'],
  'service-not-allowed': ['permission', 'The browser does not allow speech recognition here.'],
  'audio-capture': ['no-device', 'No microphone was found.'],
  network: ['network', 'Browser speech recognition needs an internet connection (it runs on the browser vendor’s servers). Use the local engine offline.'],
  'language-not-supported': ['language', 'This language is not supported by the browser’s speech recognition.'],
}

/**
 * Browser speech recognition. In Chrome this sends audio to Google's servers
 * unless on-device recognition is available for the language, so it is
 * opt-in and always labelled.
 */
export function createWebSpeechEngine(opts: { onDevice: boolean; privacy: Privacy }): SttEngine {
  return {
    id: 'webspeech',
    label: opts.privacy === 'on-device' ? 'Browser (on-device)' : 'Browser (cloud)',
    privacy: opts.privacy,
    streaming: true,
    start: async (language, cb) => {
      const SR = getRecognitionCtor()
      if (!SR) throw new VoiceError('unsupported', 'This browser has no speech recognition. Use the local engine.')
      const rec = new SR()
      rec.lang = RECOGNITION_LANG[language]
      // Hands-free turns let the browser end recognition at the first pause.
      rec.continuous = !cb.endpointing
      rec.interimResults = true
      if (opts.onDevice && 'processLocally' in rec) rec.processLocally = true

      let finalText = ''
      let interim = ''
      let error: VoiceError | null = null
      let ended = false
      let resolveEnd!: () => void
      const endPromise = new Promise<void>((r) => (resolveEnd = r))

      rec.onresult = (e) => {
        if (!finalText && !interim) cb.onSpeechStart?.()
        interim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]
          if (r.isFinal) finalText += r[0].transcript
          else interim += r[0].transcript
        }
        cb.onInterim?.((finalText + interim).trim())
      }
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return
        const [code, msg] = ERRORS[e.error] ?? ['engine', `Speech recognition error: ${e.error}`]
        error = new VoiceError(code, msg)
      }
      rec.onend = () => {
        ended = true
        resolveEnd()
        cb.onAutoStop?.()
      }

      try {
        rec.start()
      } catch (err) {
        throw new VoiceError('engine', err instanceof Error ? err.message : 'Could not start speech recognition.')
      }
      cb.onPhase?.('listening')

      return {
        cancel: () => {
          rec.onresult = null
          rec.abort()
        },
        stop: async () => {
          if (!ended) rec.stop()
          await endPromise
          if (error) throw error
          return (finalText + ' ' + interim).replace(/\s+/g, ' ').trim()
        },
      }
    },
  }
}
