import type { ModelInfo } from '../../ollama/types'
import { VoiceError } from '../audio/recorder'
import type { SpeechLanguage, VoiceSettings } from '../types'
import { createOllamaSttEngine } from './ollamaAudio'
import type { SttEngine } from './types'
import { createWebSpeechEngine, getRecognitionCtor, onDeviceAvailability } from './webSpeech'

export function audioModels(models: ModelInfo[]): ModelInfo[] {
  return models.filter((m) => m.capabilities.includes('audio') && m.capabilities.includes('completion'))
}

export function resolveSttModel(models: ModelInfo[], preferred: string | null): ModelInfo | null {
  const audio = audioModels(models)
  return audio.find((m) => m.name === preferred) ?? audio[0] ?? null
}

/** Builds the configured engine, refusing cloud recognition without explicit consent. */
export async function createSttEngine(
  settings: VoiceSettings,
  language: SpeechLanguage,
  ctx: { baseUrl: string; keepAlive: string; models: ModelInfo[] },
): Promise<SttEngine> {
  if (settings.sttEngine === 'webspeech') {
    if (!getRecognitionCtor()) throw new VoiceError('unsupported', 'This browser has no speech recognition. Switch to the local engine in Settings → Voice.')
    const onDevice = settings.webSpeechOnDevice && (await onDeviceAvailability(language)) === 'available'
    if (!onDevice && !settings.webSpeechAllowed) {
      throw new VoiceError(
        'engine',
        'Browser speech recognition would send your audio to the browser vendor’s servers. Allow it in Settings → Voice, or use the local engine.',
      )
    }
    return createWebSpeechEngine({ onDevice, privacy: onDevice ? 'on-device' : 'cloud' })
  }
  return createOllamaSttEngine({ baseUrl: ctx.baseUrl, keepAlive: ctx.keepAlive, model: resolveSttModel(ctx.models, settings.sttModel)?.name ?? null })
}
