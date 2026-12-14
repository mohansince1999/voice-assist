import { useCallback, useEffect, useRef, useState } from 'react'
import { VoiceError } from '../lib/voice/audio/recorder'
import { createSttEngine } from '../lib/voice/stt'
import type { SttSession } from '../lib/voice/stt/types'
import type { Privacy, SpeechLanguage } from '../lib/voice/types'
import { useOllamaStore } from '../store/ollamaStore'
import { useSettingsStore } from '../store/settingsStore'

export type DictationState = 'idle' | 'starting' | 'listening' | 'transcribing'

export interface Dictation {
  state: DictationState
  level: number
  interim: string
  error: string | null
  privacy: Privacy | null
  startedAt: number | null
  start: (language?: SpeechLanguage) => Promise<void>
  /** Stops listening; the final transcript is delivered to `onText`. */
  stop: () => Promise<void>
  cancel: () => void
  clearError: () => void
}

/** Microphone → text using the engine chosen in Settings → Voice. */
export function useDictation(onText: (text: string) => void): Dictation {
  const settings = useSettingsStore((s) => s.settings)
  const models = useOllamaStore((s) => s.models)
  const [state, setState] = useState<DictationState>('idle')
  const [level, setLevel] = useState(0)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [privacy, setPrivacy] = useState<Privacy | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const session = useRef<SttSession | null>(null)
  const stopping = useRef(false)
  const onTextRef = useRef(onText)
  useEffect(() => {
    onTextRef.current = onText
  }, [onText])

  const reset = () => {
    session.current = null
    stopping.current = false
    setState('idle')
    setLevel(0)
    setInterim('')
    setStartedAt(null)
  }

  const stop = useCallback(async () => {
    const s = session.current
    if (!s || stopping.current) return
    stopping.current = true
    setState('transcribing')
    try {
      const text = await s.stop()
      if (text) onTextRef.current(text)
      else setError('No speech was detected.')
    } catch (err) {
      if (!(err instanceof VoiceError && err.code === 'aborted')) setError(err instanceof Error ? err.message : String(err))
    } finally {
      reset()
    }
  }, [])

  const start = useCallback(
    async (language?: SpeechLanguage) => {
      if (session.current) return
      setError(null)
      setInterim('')
      setState('starting')
      try {
        const engine = await createSttEngine(settings.voice, language ?? settings.voice.sttLanguage, {
          baseUrl: settings.ollamaUrl,
          keepAlive: settings.keepAlive,
          models,
        })
        setPrivacy(engine.privacy)
        session.current = await engine.start(language ?? settings.voice.sttLanguage, {
          onLevel: setLevel,
          onInterim: setInterim,
          onPhase: (p) => setState(p),
          onAutoStop: () => void stop(),
        })
        setStartedAt(Date.now())
      } catch (err) {
        reset()
        setError(err instanceof Error ? err.message : String(err))
      }
    },
    [settings, models, stop],
  )

  const cancel = useCallback(() => {
    session.current?.cancel()
    reset()
  }, [])

  // Release the microphone if the component unmounts mid-recording.
  useEffect(() => () => session.current?.cancel(), [])

  return { state, level, interim, error, privacy, startedAt, start, stop, cancel, clearError: () => setError(null) }
}
