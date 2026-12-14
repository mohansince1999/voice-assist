import type { VadOptions } from '../audio/vad'
import type { Privacy, SpeechLanguage, SttEngineId } from '../types'

export type DictationPhase = 'listening' | 'transcribing'

export interface SttCallbacks {
  /** Live partial transcript (engines that support it). */
  onInterim?: (text: string) => void
  /** Microphone input level 0..1. */
  onLevel?: (level: number) => void
  onPhase?: (phase: DictationPhase) => void
  /** Engine stopped by itself (silence, time limit). Call `stop()` to get the text. */
  onAutoStop?: () => void
  /** End the turn automatically when the speaker goes quiet (hands-free). */
  endpointing?: VadOptions
  /** Speech detected (engines that can tell). */
  onSpeechStart?: () => void
}

export interface SttSession {
  /** Stops listening and resolves with the final transcript ('' if nothing was said). */
  stop: () => Promise<string>
  cancel: () => void
}

export interface SttEngine {
  id: SttEngineId
  label: string
  privacy: Privacy
  /** Live interim transcripts while speaking. */
  streaming: boolean
  start: (language: SpeechLanguage, cb: SttCallbacks) => Promise<SttSession>
}
