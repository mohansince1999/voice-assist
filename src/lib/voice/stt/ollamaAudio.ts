import { blobToBase64 } from '../../images/process'
import { OllamaClient } from '../../ollama/client'
import { startRecording, toWav16k, VoiceError } from '../audio/recorder'
import type { SpeechLanguage } from '../types'
import type { SttEngine } from './types'

const NO_SPEECH = 'NO_SPEECH'

export const TRANSCRIBE_PROMPTS: Record<SpeechLanguage, string> = {
  en: `Transcribe this English speech exactly as spoken. Output only the transcription. If there is no speech, output exactly: ${NO_SPEECH}`,
  ta: `Transcribe this Tamil speech exactly as spoken, in Tamil script. Output only the transcription. If there is no speech, output exactly: ${NO_SPEECH}`,
  tanglish:
    'This speech mixes Tamil and English (Tanglish). Transcribe it exactly as spoken using Latin letters for every word, ' +
    `as people type Tanglish in chat. Output only the transcription. If there is no speech, output exactly: ${NO_SPEECH}`,
}

/** Cleans model output into a plain transcript. */
export function cleanTranscript(raw: string): string {
  const t = raw
    .trim()
    .replace(/^(transcription|transcript)\s*[:：-]\s*/i, '')
    .replace(/^["“'`]+|["”'`]+$/g, '')
    .trim()
  return t.replace(/[.*`"]/g, '').trim().toUpperCase() === NO_SPEECH ? '' : t
}

/** Below this RMS level a recording is treated as silence and not sent to the model. */
export const SILENCE_RMS = 0.004

/**
 * Local speech-to-text via an Ollama model with the `audio` capability
 * (gemma4). Audio is recorded, converted to 16 kHz WAV and sent to Ollama on
 * this machine — nothing leaves the computer. Ollama takes audio clips in the
 * same `images` field it uses for pictures.
 */
export function createOllamaSttEngine(opts: { baseUrl: string; model: string | null; keepAlive: string }): SttEngine {
  return {
    id: 'ollama',
    label: `Local · ${opts.model ?? 'no audio model'}`,
    privacy: 'local',
    streaming: false,
    start: async (language, cb) => {
      if (!opts.model) throw new VoiceError('engine', 'No installed Ollama model supports audio input.')
      const rec = await startRecording({ onLevel: cb.onLevel, onAutoStop: cb.onAutoStop, endpointing: cb.endpointing, onSpeechStart: cb.onSpeechStart })
      cb.onPhase?.('listening')
      const abort = new AbortController()
      return {
        cancel: () => {
          abort.abort()
          rec.cancel()
        },
        stop: async () => {
          const blob = await rec.stop()
          cb.onPhase?.('transcribing')
          const { wav, seconds, level } = await toWav16k(blob)
          if (seconds < 0.3 || level < SILENCE_RMS) return ''
          const audio = await blobToBase64(new Blob([wav], { type: 'audio/wav' }))
          const client = new OllamaClient(opts.baseUrl)
          try {
            const res = await client.chat(
              {
                model: opts.model!,
                messages: [{ role: 'user', content: TRANSCRIBE_PROMPTS[language], images: [audio] }],
                keep_alive: opts.keepAlive,
                think: false,
                options: { temperature: 0, num_predict: 400 },
              },
              { signal: abort.signal },
            )
            return cleanTranscript(res.message.content)
          } catch (err) {
            if ((err as { kind?: string }).kind === 'aborted') throw new VoiceError('aborted', 'Cancelled.')
            throw new VoiceError('engine', `Transcription failed: ${err instanceof Error ? err.message : String(err)}`)
          }
        },
      }
    },
  }
}
